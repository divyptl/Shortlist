import { describe, expect, it } from "vitest";
import { activeFilterCount, applyOutcome, emptyJobFilters, filterQuery, isNewListing, isWatched, JobFilters, newSinceLabel, peopleLabel, plainReason, postedLabel, profileSkills, startVisit,
  setWatched, toggleWatch, VISIT_GAP_MS, WATCH_LIMIT } from "./job-filters";
import type { ApplicationData } from "../../contracts/types";

describe("job filters", () => {
  it("builds a query with only the filters in use", () => {
    const params = filterQuery({ ...emptyJobFilters, q: " stripe ", type: "internship", season: "profile", hideTracked: true }, "p1", true);
    expect(Object.fromEntries(params)).toEqual({ profileId: "p1", limit: "50", q: "stripe", type: "internship", season: "profile", hideTracked: "true" });
    expect(filterQuery({ ...emptyJobFilters, season: "profile" }, "p1", false).has("season")).toBe(false);
    expect(activeFilterCount(emptyJobFilters)).toBe(0);
    expect(activeFilterCount({ ...emptyJobFilters, minScore: "70", q: "x" })).toBe(2);
  });
  it("explains scoring reasons in plain words", () => {
    expect(plainReason("role: matched")).toBe("✓ Role matches");
    expect(plainReason("country: US matched")).toBe("✓ Country — US");
    expect(plainReason("season: matched Summer 2027")).toBe("✓ Season — Summer 2027");
    expect(plainReason("resume skills: 3 of 5 matched")).toBe("Skills: 3 of 5 matched");
    expect(plainReason("opportunity type: no match")).toBe("✗ Job type doesn’t match");
    expect(plainReason("keywords: unknown; half credit")).toBe("? Keywords not stated in the posting");
  });
  it("describes posting age", () => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    expect(postedLabel("2026-12-12T01:00:00Z", now)).toBe("Today");
    expect(postedLabel("2026-12-11T01:00:00Z", now)).toBe("Yesterday");
    expect(postedLabel("2026-10-01T00:00:00Z", now)).toBe("2 months ago");
  });
  it("asks the server for new listings only when given a baseline", () => {
    expect(filterQuery(emptyJobFilters, "p1", false, "2026-12-01T00:00:00.000Z").get("firstSeenAfter")).toBe("2026-12-01T00:00:00.000Z");
    expect(filterQuery(emptyJobFilters, "p1", false, null).has("firstSeenAfter")).toBe(false);
  });
  it("marks listings first seen after the last visit", () => {
    const baseline = "2026-12-10T12:00:00.000Z";
    expect(isNewListing("2026-12-11T00:00:00.000Z", baseline)).toBe(true);
    expect(isNewListing(baseline, baseline)).toBe(false);
    expect(isNewListing("2026-12-11T00:00:00.000Z", null)).toBe(false);
    expect(newSinceLabel(1200)).toMatch(/^1.?200 new since your last visit$/);
  });
  it("keeps the baseline within a visit and moves it on the next visit", () => {
    const now = new Date("2026-12-12T12:00:00.000Z");
    const first = startVisit(null, now);
    expect(first).toEqual({ visitStart: now.toISOString(), baseline: null, lastActive: now.toISOString() });
    expect(startVisit({ junk: true }, now).baseline).toBeNull();
    const visit = { visitStart: "2026-12-12T11:50:00.000Z", baseline: "2026-12-01T00:00:00.000Z", lastActive: "2026-12-12T11:55:00.000Z" };
    // A reload a few minutes later is the same visit, so the markers do not disappear.
    expect(startVisit(visit, now)).toEqual({ ...visit, lastActive: now.toISOString() });
    const later = new Date(Date.parse(visit.lastActive) + VISIT_GAP_MS);
    expect(startVisit(visit, later)).toEqual({ visitStart: later.toISOString(), baseline: visit.visitStart, lastActive: later.toISOString() });
  });

  it("keeps the watched-only filter in the browser and reads filters stored before it existed", () => {
    expect(Object.fromEntries(filterQuery({ ...emptyJobFilters, watchedOnly: true }, "p1", false))).toEqual({ profileId: "p1", limit: "50" });
    expect(activeFilterCount({ ...emptyJobFilters, watchedOnly: true })).toBe(1);
    const { watchedOnly: _unused, ...stored } = emptyJobFilters;
    void _unused;
    expect(JobFilters.parse(stored)).toEqual(emptyJobFilters);
  });
  it("matches watched companies by company key, including longer names of the same company", () => {
    expect(isWatched("Google LLC", ["google"])).toBe(true);
    expect(isWatched("Google Cloud", ["Google"])).toBe(true);
    expect(isWatched("Google", ["Google Cloud"])).toBe(true);
    expect(isWatched("Googleplex", ["Google"])).toBe(false);
    expect(isWatched("Procter & Gamble", ["procter and gamble co."])).toBe(true);
    expect(isWatched("Acme", [])).toBe(false);
  });
  it("toggles a company on the watch list without touching other entries", () => {
    expect(toggleWatch(["Stripe"], " Swiggy Pvt Ltd ")).toEqual(["Stripe", "Swiggy Pvt Ltd"]);
    // Unwatching removes every entry that made the company count as watched, so the star always flips.
    expect(toggleWatch(["Stripe", "swiggy", "Swiggy Ltd", "Swiggy Instamart"], "Swiggy")).toEqual(["Stripe"]);
    expect(toggleWatch(["Google"], "Google Cloud")).toEqual([]);
    expect(toggleWatch(["Google Cloud"], "Google")).toEqual([]);
    expect(toggleWatch(["Google"], "Googleplex")).toEqual(["Google", "Googleplex"]);
    expect(setWatched(["Google"], "Google Cloud", true)).toEqual(["Google"]);
    expect(setWatched(["Stripe"], "Google", false)).toEqual(["Stripe"]);
    const full = Array.from({ length: WATCH_LIMIT }, (_, i) => `Company ${i}`);
    expect(toggleWatch(full, "One more")).toBeNull();
    expect(toggleWatch(full, "company 3")).toHaveLength(WATCH_LIMIT - 1);
  });
  it("combines profile and resume skills once each", () => {
    expect(profileSkills({ skills: ["SQL", "Python"], resume: { fileName: "cv.pdf", uploadedAt: "2026-12-01T00:00:00.000Z", skills: ["python", "Excel"] } }))
      .toEqual(["SQL", "Python", "Excel"]);
    expect(profileSkills({ skills: [], resume: null })).toEqual([]);
  });
  it("describes the result of Apply and how to undo it", () => {
    const application = { stage: "Applied" } as ApplicationData;
    expect(applyOutcome({ application, created: true, previousStage: null }, "Acme")).toEqual({ message: "Marked Applied at Acme.", undo: "delete" });
    expect(applyOutcome({ application, created: false, previousStage: "Saved" }, "Acme")).toEqual({ message: "Marked Applied at Acme.", undo: "move" });
    expect(applyOutcome({ application: { ...application, stage: "Interviewing" }, created: false, previousStage: "Interviewing" }, "Acme"))
      .toEqual({ message: "Your application at Acme is already at Interviewing.", undo: null });
    expect(peopleLabel(1)).toBe("1 person you know");
    expect(peopleLabel(3)).toBe("3 people you know");
  });
});
