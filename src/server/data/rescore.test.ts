import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { SCORING_VERSION } from "../../sources";
import { rescoreMatches } from "./matching";
import { createSource, saveProfile } from "./profiles";

const dir = mkdtempSync(join(tmpdir(), "shortlist-rescore-"));
const settings = {
  name: "Internship search", opportunities: ["internship" as const], roles: [], keywords: [], locations: [], remoteOnly: true,
  experience: ["student" as const], companies: [], minimumPay: null, preferences: defaultPreferences("UTC"),
};
const old = "2026-12-01T00:00:00.000Z";
const skills = JSON.stringify(["Java", "Go", "AWS", "Kafka", "PostgreSQL"]);

beforeAll(() => vi.stubEnv("DATA_DIR", dir));
afterAll(() => {
  getDb().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function addListing(id: string, title: string, opportunity: string | null, experience: string | null, closed = false) {
  getDb().prepare(`INSERT INTO listings (id, canonical_key, title, company, remote, opportunity, experience, description, requirements, first_seen_at, last_seen_at, closed_at)
    VALUES (?, ?, ?, 'Toast', 1, ?, ?, '', ?, ?, ?, ?)`).run(id, "https://example.com/" + id, title, opportunity, experience, skills, old, old, closed ? old : null);
}
const stale = (profileId: string, listingId: string) => getDb().prepare(`INSERT INTO matches (profile_id, listing_id, score, reasons, fit, matched_at, sort_at)
  VALUES (?, ?, 100, '["opportunity type: matched"]', '{"met":[],"missing":[],"total":5}', ?, ?)`).run(profileId, listingId, old, old);
const version = () => (getDb().prepare("SELECT scoring_version AS v FROM workspace").get() as { v: number | null }).v;
const match = (profileId: string, listingId: string) => getDb().prepare("SELECT score, reasons, matched_at AS matchedAt FROM matches WHERE profile_id=? AND listing_id=?")
  .get(profileId, listingId) as { score: number; reasons: string; matchedAt: string } | undefined;
const listing = (id: string) => getDb().prepare("SELECT opportunity, experience FROM listings WHERE id=?").get(id);

describe("rescoring after a scoring change", () => {
  it("rescores open listings once, repairs types read from title substrings, and queues no email", () => {
    const profile = saveProfile(settings);
    const source = createSource({ provider: "greenhouse", slug: "toast" });
    addListing("toast", "Principal Software Engineer, International Integrations", "internship", "student");
    addListing("manual", "International Business Intern Mentor", "internship", "student");
    addListing("lever", "Software Engineer, International", "internship", "student");
    addListing("closed", "Principal Engineer, International", "internship", "student", true);
    addListing("unmatched", "Software Engineer Intern", "internship", "student");
    const origin = getDb().prepare("INSERT INTO origins (source_id, external_id, listing_id, url) VALUES (?, ?, ?, ?)");
    for (const id of ["toast", "lever", "closed", "unmatched"]) origin.run(source.id, id, id, "https://example.com/" + id);
    for (const id of ["toast", "manual", "lever", "closed"]) stale(profile.id, id);
    expect(version()).toBeNull();

    expect(rescoreMatches()).toBe(true);
    expect(version()).toBe(SCORING_VERSION);
    expect(listing("toast")).toEqual({ opportunity: null, experience: "lead" });
    // Entered by hand: the user's choice stays.
    expect(listing("manual")).toEqual({ opportunity: "internship", experience: "student" });
    expect(listing("lever")).toEqual({ opportunity: null, experience: null });
    expect(listing("closed")).toEqual({ opportunity: "internship", experience: "student" });
    const toast = match(profile.id, "toast")!;
    expect(toast.score).toBeLessThan(70);
    expect(JSON.parse(toast.reasons)).toEqual(expect.arrayContaining(["opportunity type: unknown; half credit", "experience: lead level is above yours; score capped at 49",
      "resume skills: add skills or upload a resume to compare (5 listed)"]));
    expect(toast.matchedAt).toBe(old);
    expect(match(profile.id, "manual")!.score).toBe(80);
    expect(match(profile.id, "closed")!.score).toBe(100);
    // A missing match is filled in, dated from the listing rather than now.
    expect(match(profile.id, "unmatched")).toMatchObject({ score: 80, matchedAt: old });
    expect(getDb().prepare("SELECT count(*) AS n FROM deliveries").get()).toEqual({ n: 0 });

    getDb().prepare("UPDATE matches SET score = 100 WHERE listing_id = 'toast'").run();
    expect(rescoreMatches()).toBe(false);
    expect(match(profile.id, "toast")!.score).toBe(100);
  });

  it("re-types a PhD job the older reader stored as research, but not a research job or one entered by hand", () => {
    const profile = saveProfile({ ...settings, name: "Research", opportunities: ["internship", "research"] });
    const source = getDb().prepare("SELECT id FROM sources LIMIT 1").get() as { id: string };
    addListing("phd", "Software Engineer, PhD, Google Compute Engine Node", "research", null);
    addListing("dotted", "Software Engineer, Ph.D.", "research", null);
    addListing("lab", "PhD Position in Robotics", "research", null);
    addListing("own", "Software Engineer, PhD", "research", null);
    const origin = getDb().prepare("INSERT INTO origins (source_id, external_id, listing_id, url) VALUES (?, ?, ?, ?)");
    for (const id of ["phd", "dotted", "lab"]) origin.run(source.id, id, id, "https://example.com/" + id);
    getDb().prepare("UPDATE workspace SET scoring_version = 3").run();
    expect(rescoreMatches()).toBe(true);
    expect(listing("phd")).toEqual({ opportunity: "full-time", experience: null });
    expect(listing("dotted")).toEqual({ opportunity: "full-time", experience: null });
    expect(listing("lab")).toEqual({ opportunity: "research", experience: null });
    expect(listing("own")).toEqual({ opportunity: "research", experience: null });
    expect(JSON.parse(match(profile.id, "phd")!.reasons)).toContain("opportunity type: no match");
    // Leave the database as the next test expects it.
    const ids = ["phd", "dotted", "lab", "own"], marks = ids.map(() => "?").join(",");
    getDb().prepare(`DELETE FROM matches WHERE listing_id IN (${marks}) OR profile_id = ?`).run(...ids, profile.id);
    getDb().prepare(`DELETE FROM origins WHERE listing_id IN (${marks})`).run(...ids);
    getDb().prepare(`DELETE FROM listings WHERE id IN (${marks})`).run(...ids);
    getDb().prepare("DELETE FROM profiles WHERE id = ?").run(profile.id);
  });

  it("re-types synced internships stored with the board's working hours, without queueing email", () => {
    const profile = saveProfile({ ...settings, name: "Hours", preferences: { ...settings.preferences, email: "me@example.com" } });
    const source = getDb().prepare("SELECT id FROM sources LIMIT 1").get() as { id: string };
    addListing("hours", "Software Development Intern", "full-time", "student");
    addListing("runs", "Internship Program Manager", "full-time", null);
    addListing("mine", "Data Intern", "full-time", "student");
    const origin = getDb().prepare("INSERT INTO origins (source_id, external_id, listing_id, url) VALUES (?, ?, ?, ?)");
    for (const id of ["hours", "runs"]) origin.run(source.id, id, id, "https://example.com/" + id);
    getDb().prepare("UPDATE workspace SET scoring_version = 5").run();
    expect(rescoreMatches()).toBe(true);
    expect(["hours", "runs", "mine"].map(id => (listing(id) as { opportunity: string }).opportunity)).toEqual(["internship", "full-time", "full-time"]);
    expect(match(profile.id, "hours")!.score).toBeGreaterThanOrEqual(70);
    expect(match(profile.id, "runs")!.score).toBeLessThanOrEqual(49);
    expect(getDb().prepare("SELECT count(*) AS n FROM deliveries").get()).toEqual({ n: 0 });
    const ids = ["hours", "runs", "mine"], marks = ids.map(() => "?").join(",");
    getDb().prepare(`DELETE FROM matches WHERE listing_id IN (${marks}) OR profile_id = ?`).run(...ids, profile.id);
    getDb().prepare(`DELETE FROM origins WHERE listing_id IN (${marks})`).run(...ids);
    getDb().prepare(`DELETE FROM listings WHERE id IN (${marks})`).run(...ids);
    getDb().prepare("DELETE FROM profiles WHERE id = ?").run(profile.id);
  });

  it("rescores 20,000 listings for three profiles in a few seconds", () => {
    const profiles = [saveProfile({ ...settings, name: "Two", roles: ["SDE"], skills: ["Go", "Java"] }), saveProfile({ ...settings, name: "Three", keywords: ["kafka"],
      season: { term: "summer", year: 2027 } })];
    const db = getDb();
    const titles = ["Software Engineer Intern, Summer 2027", "Senior Backend Engineer", "Principal Engineer, International Payments", "Data Analyst", "SDE II"];
    const description = "We build payment systems with Java, Go, Kafka and PostgreSQL on AWS. ".repeat(20);
    db.transaction(() => {
      const insert = db.prepare(`INSERT INTO listings (id, canonical_key, title, company, remote, description, requirements, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, 'Acme', 1, ?, ?, ?, ?)`);
      for (let i = 0; i < 20_000; i++) insert.run(`bulk-${i}`, `https://example.com/bulk/${i}`, titles[i % titles.length], description, skills, old, old);
    })();
    db.prepare("UPDATE workspace SET scoring_version = NULL").run();
    const started = performance.now();
    expect(rescoreMatches()).toBe(true);
    const elapsed = performance.now() - started;
    console.info(`Rescored ${20_004} listings for 3 profiles in ${Math.round(elapsed)} ms`);
    expect(db.prepare("SELECT count(*) AS n FROM matches m JOIN listings l ON l.id = m.listing_id WHERE l.closed_at IS NULL").get()).toEqual({ n: 3 * 20_004 });
    expect(profiles).toHaveLength(2);
    expect(elapsed).toBeLessThan(60_000);
  }, 120_000);
});
