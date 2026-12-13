import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultPreferences } from "../../shared/preferences";
import { getDb } from "../../db/client";
import { addEvent, applicationDetail, createApplication, editApplication, listApplications, moveApplication } from "./applications";
import { createListing, listMatches, lookupListing } from "./listings";
import { dashboard } from "./metrics";
import { createSource, deleteSource, getProfile, getWorkspace, getWorkspaceSettings, listSources, saveProfile, setAutoSources, setResume } from "./profiles";
import { listings, origins, removedSources } from "../../db/schema";
import { orm } from "../../db/client";

const dir = mkdtempSync(join(tmpdir(), "shortlist-data-"));
const settings = {
  name: "Test", opportunities: ["internship" as const], roles: [], keywords: [], locations: [],
  remoteOnly: false, experience: [], companies: [], minimumPay: null, preferences: defaultPreferences("America/Los_Angeles"),
};
const vacancy = {
  company: "Fictional Mill", title: "Engineering", remote: null, location: null, opportunity: null, experience: null,
  description: "", url: "https://example.org/jobs/123", pay: null, postedAt: null,
};

beforeAll(() => vi.stubEnv("DATA_DIR", dir));
afterAll(() => {
  getDb().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("workspace persistence", () => {
  it("isolates profiles, preserves movement clocks, and rejects stale edits", () => {
    expect(getWorkspace().activeProfileId).toBeNull();
    const first = saveProfile(settings);
    const second = saveProfile({ ...settings, name: "Second profile" });
    expect(getWorkspace().activeProfileId).toBe(second.id);
    const listing = createListing(vacancy);
    expect(lookupListing(first.id, vacancy.url)?.id).toBe(listing.id);
    const app = createApplication({ profileId: first.id, listing: listing.id, stage: "Saved" });
    expect(listApplications(second.id)).toEqual([]);
    expect(() => createApplication({ profileId: first.id, listing: listing.id, stage: "Applied" })).toThrow(/already/);
    expect(createApplication({ profileId: second.id, listing: listing.id, stage: "Saved" }).profileId).toBe(second.id);
    expect(moveApplication(app.id, { stage: "Saved", expectedVersion: 0 })).toEqual(app);
    const edited = editApplication(app.id, { details: { ...app.details, notes: "Updated" }, expectedVersion: 0 });
    expect(edited.movedAt).toBe(app.movedAt);
    expect(() => moveApplication(app.id, { stage: "Applied", expectedVersion: 0 })).toThrow(/changed/);
    addEvent(app.id, { kind: "deadline", title: "Apply", startsAt: "2026-11-24T00:00:00.000Z", endsAt: null });
    expect(applicationDetail(app.id).history).toHaveLength(1);
    moveApplication(app.id, { stage: "Applied", expectedVersion: 1 });
    expect(applicationDetail(app.id).history.map(row => row.to)).toEqual(["Saved", "Applied"]);
    expect(applicationDetail(app.id).events).toHaveLength(1);
    createListing({ ...vacancy, url: null, title: "Second role" });
    const page = listMatches(first.id, null, 1);
    expect(page.nextCursor).toBeTruthy();
    const next = listMatches(first.id, page.nextCursor, 1);
    expect(next.nextCursor).toBeNull();
    expect(page.data[0]?.listing.id).not.toBe(next.data[0]?.listing.id);
    const cutoff = [...page.data, ...next.data].map(row => row.listing.firstSeenAt).sort()[0]!;
    expect(listMatches(first.id, null, 50, { firstSeenAfter: cutoff }).total).toBeLessThan(2);
    expect(listMatches(first.id, null, 50, { firstSeenAfter: "2000-01-01T00:00:00.000Z" }).total).toBe(2);
  });

  it("uses distinct logged milestones and local Monday buckets", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-07T04:00:00.000Z")); // Sunday evening in Los Angeles.
      const profile = saveProfile({ ...settings, name: "Metrics" });
      const app = createApplication({ profileId: profile.id, listing: vacancy, stage: "Applied" });
      moveApplication(app.id, { expectedVersion: 0, stage: "Offer" });
      moveApplication(app.id, { expectedVersion: 1, stage: "Applied" });
      const second = createApplication({ profileId: profile.id, listing: { ...vacancy, url: null }, stage: "Interviewing" });
      moveApplication(second.id, { expectedVersion: 0, stage: "Applied" });
      const report = dashboard(profile.id, "2026-12-08T18:00:00.000Z");
      expect(report.response).toEqual({ responded: 1, submitted: 2 });
      expect(report.weeks.slice(-2)).toEqual([
        { weekStart: "2026-11-30", applications: 2 }, { weekStart: "2026-12-07", applications: 0 },
      ]);
      expect(report.funnel.find(row => row.stage === "Online Assessment")?.count).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("persists skill preferences, computes both fit directions, and filters full fits before paging", () => {
    const profile = saveProfile({ ...settings, name: "Skill fit", skills: ["JS", "React"], graduationYear: 2027 });
    const requiredListing = createListing({ ...vacancy, url: null, title: "Frontend engineer", requirements: ["React", "TypeScript"] });
    const noRequirements = createListing({ ...vacancy, url: null, title: "Generalist", requirements: [] });
    const partial = listMatches(profile.id, null, 20).data.find(row => row.listing.id === requiredListing.id);
    expect(partial?.match.fit).toEqual({ met: ["React"], missing: ["TypeScript"], total: 2 });
    expect(listMatches(profile.id, null, 20, true).data).toEqual([]);

    saveProfile({ ...settings, name: profile.name, skills: ["React", "TypeScript"], graduationYear: 2027 }, profile.id);
    const full = listMatches(profile.id, null, 20, true).data;
    expect(full.map(row => row.listing.id)).toEqual([requiredListing.id]);
    expect(full[0]?.match.fit).toEqual({ met: ["React", "TypeScript"], missing: [], total: 2 });
    const application = createApplication({ profileId: profile.id, listing: requiredListing.id });
    expect(applicationDetail(application.id).match?.fit).toEqual({ met: ["React", "TypeScript"], missing: [], total: 2 });
    expect(listMatches(profile.id, null, 20, true).data.some(row => row.listing.id === noRequirements.id)).toBe(false);
  });

  it("filters discovery by text, type, season and skills, and counts the total", () => {
    const profile = saveProfile({ ...settings, name: "Season", season: { term: "summer", year: 2027 }, skills: ["Python"] });
    const summer = createListing({ ...vacancy, url: null, company: "Acme Rockets", title: "Software Intern (Summer 2027)", requirements: ["Python", "Go"] });
    const old = createListing({ ...vacancy, url: null, company: "Acme Rockets", title: "Software Intern (Summer 2026)", requirements: ["Rust"] });
    const fullTime = createListing({ ...vacancy, url: null, company: "Other Co", title: "Staff Engineer", opportunity: "full-time" });
    const ids = (filters: Parameters<typeof listMatches>[3]) => listMatches(profile.id, null, 50, filters).data.map(row => row.listing.id);
    expect(ids({ q: "acme" })).toEqual(expect.arrayContaining([summer.id, old.id]));
    expect(ids({ q: "acme" })).not.toContain(fullTime.id);
    expect(ids({ type: "internship" })).not.toContain(fullTime.id);
    expect(ids({ season: "profile" })).toEqual([summer.id]);
    expect(ids({ skills: "most" })).toContain(summer.id);
    expect(ids({ skills: "most" })).not.toContain(old.id);
    expect(listMatches(profile.id, null, 1, { q: "acme" }).total).toBe(2);
    const reasons = listMatches(profile.id, null, 50, { season: "profile" }).data[0]!.match.reasons;
    expect(reasons).toContain("season: matched Summer 2027");
    expect(reasons).toContain("resume skills: 1 of 2 matched");
    createApplication({ profileId: profile.id, listing: summer.id });
    expect(ids({ hideTracked: true })).not.toContain(summer.id);
  });

  it("keeps an uploaded resume when the profile is edited, and counts its skills", () => {
    const profile = saveProfile({ ...settings, name: "Resume" });
    setResume(profile.id, { fileName: "cv.pdf", uploadedAt: "2026-12-12T00:00:00.000Z", skills: ["TypeScript"] });
    const { id: _id, createdAt: _created, resume: _resume, ...input } = getProfile(profile.id);
    void _id; void _created; void _resume;
    // The HTTP layer fills a missing resume with null; an edit must still keep the uploaded one.
    expect(saveProfile({ ...input, resume: null, name: "Renamed" }, profile.id).resume?.fileName).toBe("cv.pdf");
    const listing = createListing({ ...vacancy, url: null, title: "TS role", requirements: ["TypeScript"] });
    expect(listMatches(profile.id, null, 100).data.find(row => row.listing.id === listing.id)?.match.fit.met).toEqual(["TypeScript"]);
    expect(setResume(profile.id, null).resume).toBeNull();
  });

  it("removes a source with listings only it found, and keeps tracked or shared listings", () => {
    const profile = saveProfile({ ...settings, name: "Sources" });
    const source = createSource({ provider: "greenhouse", slug: "removable" });
    const other = createSource({ provider: "ashby", slug: "keeper" });
    const only = createListing({ ...vacancy, url: "https://example.org/only" });
    const shared = createListing({ ...vacancy, url: "https://example.org/shared" });
    const tracked = createListing({ ...vacancy, url: "https://example.org/tracked" });
    orm().insert(origins).values([
      { sourceId: source.id, externalId: "1", listingId: only.id, url: "https://example.org/only" },
      { sourceId: source.id, externalId: "2", listingId: shared.id, url: "https://example.org/shared" },
      { sourceId: other.id, externalId: "2", listingId: shared.id, url: "https://example.org/shared" },
      { sourceId: source.id, externalId: "3", listingId: tracked.id, url: "https://example.org/tracked" },
    ]).run();
    createApplication({ profileId: profile.id, listing: tracked.id });
    deleteSource(source.id);
    expect(listSources().map(s => s.id)).not.toContain(source.id);
    const left = orm().select({ id: listings.id }).from(listings).all().map(row => row.id);
    expect(left).not.toContain(only.id);
    expect(left).toEqual(expect.arrayContaining([shared.id, tracked.id]));
    expect(() => deleteSource(source.id)).toThrow();
  });
});

describe("source automation settings", () => {
  it("toggles automation and remembers removed sources until they are added again", () => {
    expect(getWorkspaceSettings().autoSources).toBe(true);
    expect(Object.keys(getWorkspace())).toEqual(["activeProfileId"]);
    expect(setAutoSources(false).autoSources).toBe(false);
    expect(setAutoSources(true).autoSources).toBe(true);
    const removed = () => orm().select().from(removedSources).all().map(row => row.configKey);
    const source = createSource({ provider: "remoteok" });
    deleteSource(source.id);
    expect(removed()).toContain(JSON.stringify({ provider: "remoteok" }));
    deleteSource(createSource({ provider: "remoteok" }).id);
    expect(removed().filter(key => key.includes("remoteok"))).toHaveLength(1);
    createSource({ provider: "remoteok" });
    expect(removed()).not.toContain(JSON.stringify({ provider: "remoteok" }));
  });
});
