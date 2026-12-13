import { expect, it } from "vitest";
import { firstSyncTargets, sourceName, sourcePhase, type Source } from "./sources";

const now = Date.parse("2026-12-12T12:00:00.000Z");
const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
const source = (changes: Partial<Source> = {}): Source => ({ id: "00000000-0000-4000-8000-000000000001", enabled: true,
  config: { provider: "remotive" }, nextPollAt: at(0), lastAttemptAt: null, lastSuccessAt: null,
  consecutiveFailures: 0, backoffUntil: null, lastError: null, failingSince: null, deadline: null, ...changes });

it("derives each sync phase from status timestamps", () => {
  expect(sourcePhase(source(), now)).toBe("waiting");
  expect(sourcePhase(source({ lastAttemptAt: at(1) }), now)).toBe("syncing");
  expect(sourcePhase(source({ lastAttemptAt: at(10) }), now)).toBe("waiting");
  expect(sourcePhase(source({ lastAttemptAt: at(3), lastSuccessAt: at(2) }), now)).toBe("synced");
  expect(sourcePhase(source({ lastAttemptAt: at(3), lastError: "Source sync failed.", backoffUntil: at(-60) }), now)).toBe("failed");
  // A retry after an earlier failure is in progress once its attempt follows the old backoff.
  expect(sourcePhase(source({ lastAttemptAt: at(1), lastError: "Source sync failed.", backoffUntil: at(2) }), now)).toBe("syncing");
});

it("selects enabled, never-attempted sources for the first sync", () => {
  const sources = [source(), source({ enabled: false }), source({ lastAttemptAt: at(1) })];
  expect(firstSyncTargets(sources, now)).toEqual([sources[0]]);
  expect(sourceName(source({ config: { provider: "adzuna", country: "in", query: "intern" } }))).toBe("Adzuna · IN · intern");
  expect(sourceName(source({ config: { provider: "smartrecruiters", slug: "Freshworks" } }))).toBe("SmartRecruiters · Freshworks");
  expect(sourceName(source({ config: { provider: "workable", slug: "acme" } }))).toBe("Workable · acme");
  expect(sourceName(source({ config: { provider: "recruitee", slug: "bunq" } }))).toBe("Recruitee · bunq");
});
