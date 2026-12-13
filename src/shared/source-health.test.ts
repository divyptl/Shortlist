import { describe, expect, it } from "vitest";
import { FAILING_DAYS, MIN_FAILURES, NOT_FOUND_DAYS, NOT_FOUND_ERROR, removalDue, removalReason, shouldRemove, sourceHealth, type SourceHealthInput } from "./source-health";

const DAY = 86_400_000;
const start = "2026-12-01T00:00:00.000Z";
const board = (changes: Partial<SourceHealthInput> = {}): SourceHealthInput => ({ enabled: true, consecutiveFailures: 5,
  lastError: NOT_FOUND_ERROR, failingSince: start, lastSuccessAt: null, config: { provider: "greenhouse" }, ...changes });
const after = (days: number, extraMs = 0) => new Date(Date.parse(start) + days * DAY + extraMs);

describe("sourceHealth", () => {
  it("reads paused, failing, healthy and not checked yet", () => {
    expect(sourceHealth(board({ enabled: false }))).toBe("paused");
    expect(sourceHealth(board())).toBe("failing");
    expect(sourceHealth(board({ consecutiveFailures: 0, lastSuccessAt: start }))).toBe("healthy");
    expect(sourceHealth(board({ consecutiveFailures: 0, lastSuccessAt: null }))).toBe("pending");
  });
});

describe("removal rules", () => {
  it("removes a board that was not found after the not-found period, not a moment before", () => {
    expect(removalDue(board())).toEqual(after(NOT_FOUND_DAYS));
    expect(shouldRemove(board(), after(NOT_FOUND_DAYS, -1))).toBe(false);
    expect(shouldRemove(board(), after(NOT_FOUND_DAYS))).toBe(true);
    expect(removalReason(board())).toBe(`The board wasn’t found for ${NOT_FOUND_DAYS} days.`);
  });

  it("gives other errors the longer period", () => {
    const timeout = board({ lastError: "The provider didn’t respond in time. It will retry automatically." });
    expect(removalDue(timeout)).toEqual(after(FAILING_DAYS));
    expect(shouldRemove(timeout, after(NOT_FOUND_DAYS + 1))).toBe(false);
    expect(shouldRemove(timeout, after(FAILING_DAYS))).toBe(true);
    expect(removalReason(timeout)).toBe(`It failed to sync for ${FAILING_DAYS} days.`);
  });

  it("needs several failures in a row, not one", () => {
    expect(shouldRemove(board({ consecutiveFailures: MIN_FAILURES - 1 }), after(30))).toBe(false);
    expect(shouldRemove(board({ consecutiveFailures: MIN_FAILURES }), after(30))).toBe(true);
  });

  it("never removes healthy, paused or unknown-start sources, or feeds, searches and email alerts", () => {
    expect(removalDue(board({ consecutiveFailures: 0 }))).toBeNull();
    expect(removalDue(board({ enabled: false }))).toBeNull();
    expect(removalDue(board({ failingSince: null }))).toBeNull();
    expect(removalDue(board({ failingSince: "not a date" }))).toBeNull();
    for (const provider of ["remotive", "arbeitnow", "remoteok", "adzuna", "usajobs", "email-alerts"]) {
      expect(shouldRemove(board({ config: { provider } }), after(365))).toBe(false);
    }
    for (const provider of ["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "recruitee"]) {
      expect(shouldRemove(board({ config: { provider } }), after(365))).toBe(true);
    }
  });
});
