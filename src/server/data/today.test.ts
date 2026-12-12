import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { addEvent, createApplication, moveApplication } from "./applications";
import { createListing } from "./listings";
import { dashboard } from "./metrics";
import { saveProfile } from "./profiles";
import { findDuplicates, markFollowedUp, normalized, todayFor } from "./today";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });

const now = "2026-12-10T12:00:00.000Z";
const daysAgo = (days: number) => new Date(Date.parse(now) - days * 86_400_000).toISOString();
const daysAhead = (days: number) => new Date(Date.parse(now) + days * 86_400_000).toISOString();
function profile(name = "Interns", weeklyGoal: number | null = null) {
  return saveProfile({ name, preferences: { ...defaultPreferences("UTC"), weeklyGoal }, opportunities: ["internship"], roles: ["analyst"],
    keywords: [], locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false });
}
const listing = (title: string, company: string, url: string | null = null) => createListing({ title, company, url, location: null, remote: null,
  opportunity: "internship", experience: null, description: "", pay: null, postedAt: null });
const db = () => state.shortlistDatabase!;
const setMoved = (id: string, at: string) => db().prepare("UPDATE applications SET moved_at=? WHERE id=?").run(at, id);

describe("Today", () => {
  it("lists events in the next 7 days, overdue follow-ups, closed saved postings and new strong matches", () => {
    const p = profile();
    const soon = createApplication({ profileId: p.id, listing: listing("Data Analyst Intern", "Acme").id, stage: "Saved" });
    addEvent(soon.id, { kind: "deadline", title: "Apply by", startsAt: daysAhead(2), endsAt: null });
    addEvent(soon.id, { kind: "deadline", title: "Too far", startsAt: daysAhead(9), endsAt: null });
    const quiet = createApplication({ profileId: p.id, listing: listing("Analyst", "Quiet Co").id, stage: "Applied" });
    setMoved(quiet.id, daysAgo(20));
    const booked = createApplication({ profileId: p.id, listing: listing("Analyst", "Booked Co").id, stage: "Interviewing" });
    setMoved(booked.id, daysAgo(20));
    addEvent(booked.id, { kind: "interview", title: "Panel", startsAt: daysAhead(10), endsAt: null });
    const fresh = createApplication({ profileId: p.id, listing: listing("Analyst", "Fresh Co").id, stage: "Applied" });
    setMoved(fresh.id, daysAgo(3));
    const gone = listing("Analyst Intern", "Gone Co");
    createApplication({ profileId: p.id, listing: gone.id, stage: "Saved" });
    db().prepare("UPDATE listings SET closed_at=? WHERE id=?").run(daysAgo(1), gone.id);
    const strong = listing("Analyst Intern", "Match Co");
    db().prepare("UPDATE matches SET score=85, matched_at=? WHERE listing_id=?").run(daysAgo(1), strong.id);
    const stale = listing("Analyst Intern", "Old Match");
    db().prepare("UPDATE matches SET score=90, matched_at=? WHERE listing_id=?").run(daysAgo(30), stale.id);

    const today = todayFor(p.id, now);
    expect(today.events.map(e => [e.company, e.eventTitle])).toEqual([["Acme", "Apply by"]]);
    expect(today.followUps.map(f => [f.company, f.days])).toEqual([["Quiet Co", 20]]);
    expect(today.closed.map(c => c.company)).toEqual(["Gone Co"]);
    expect(today.matches.map(m => [m.company, m.score])).toEqual([["Match Co", 85]]);
    const other = profile("Full-time");
    createApplication({ profileId: other.id, listing: strong.id });
    expect(todayFor(p.id, now).matches[0]!.trackedIn).toEqual(["Full-time"]);
    expect(today.goal.target).toBeNull();
    moveApplication(soon.id, { stage: "Applied", expectedVersion: soon.version }, "user", now);
    expect(todayFor(p.id, now).events).toEqual([]);
  });

  it("restarts the follow-up clock without changing the stage or version", () => {
    const p = profile();
    const app = createApplication({ profileId: p.id, listing: listing("Analyst", "Quiet Co").id, stage: "Applied" });
    setMoved(app.id, daysAgo(20));
    expect(todayFor(p.id, now).followUps).toHaveLength(1);
    const after = markFollowedUp(app.id, daysAgo(1));
    expect(after).toMatchObject({ stage: "Applied", version: app.version, followedUpAt: daysAgo(1) });
    expect(todayFor(p.id, now).followUps).toEqual([]);
    expect(todayFor(p.id, daysAhead(14)).followUps).toHaveLength(1);
  });
});

describe("duplicate guard", () => {
  it("matches company and role across profiles regardless of case, punctuation and legal suffixes", () => {
    const first = profile("Interns"), second = profile("Full-time");
    const original = createApplication({ profileId: first.id, listing: listing("Software Engineer - Backend", "Acme, Inc.", "https://acme.example/jobs/1").id });
    expect(normalized("Acme, Inc.")).toBe(normalized("ACME"));
    const found = findDuplicates("acme", "Software engineer, backend", undefined, second.id);
    expect(found).toEqual([expect.objectContaining({ applicationId: original.id, profileName: "Interns", sameProfile: false, stage: "Saved" })]);
    expect(findDuplicates("Acme", "Software Engineer Backend", original.id)).toEqual([]);
    expect(findDuplicates("Acme", "Frontend Engineer")).toEqual([]);
    expect(findDuplicates("Company not listed", "Software Engineer Backend")).toEqual([]);
  });
});

describe("weekly goal", () => {
  it("counts this week's first moves to Applied against the profile goal", () => {
    const p = profile("Goal", 3);
    for (const company of ["A", "B"]) {
      const app = createApplication({ profileId: p.id, listing: listing("Analyst", company).id });
      moveApplication(app.id, { stage: "Applied", expectedVersion: 0 }, "user", "2026-12-08T10:00:00.000Z");
    }
    expect(dashboard(p.id, now).goal).toEqual({ target: 3, done: 2, weeksMet: 0 });
    const third = createApplication({ profileId: p.id, listing: listing("Analyst", "C").id });
    moveApplication(third.id, { stage: "Applied", expectedVersion: 0 }, "user", "2026-12-09T10:00:00.000Z");
    expect(dashboard(p.id, now).goal).toEqual({ target: 3, done: 3, weeksMet: 1 });
    expect(todayFor(p.id, now).goal).toEqual({ target: 3, done: 3 });
  });
});
