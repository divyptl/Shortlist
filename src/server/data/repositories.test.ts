import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultPreferences } from "../../shared/preferences";
import { getDb } from "../../db/client";
import { addEvent, applicationDetail, createApplication, editApplication, listApplications, moveApplication } from "./applications";
import { createListing, listMatches, lookupListing } from "./listings";
import { dashboard } from "./metrics";
import { getWorkspace, saveProfile } from "./profiles";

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
});
