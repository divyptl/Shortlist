import { describe, expect, it } from "vitest";
import { activeFilterCount, emptyJobFilters, filterQuery, plainReason, postedLabel } from "./job-filters";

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
});
