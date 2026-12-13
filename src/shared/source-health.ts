/**
 * When a job source counts as failing, and when Shortlist removes a company board that keeps failing.
 * Shared by the server, which removes boards, and Settings, which shows the same dates.
 */
const DAY = 86_400_000;

/** Company boards. Only these are removed automatically: feeds, searches and email alerts usually fail for a setup reason. */
export const PRUNABLE_PROVIDERS: ReadonlySet<string> = new Set(["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "recruitee"]);
/** The sync error for a board the provider says does not exist. Also written by failureMessage in sync.ts. */
export const NOT_FOUND_ERROR = "This board wasn’t found. Check the board name, or remove this source.";
/** A board that does not exist is removed after this many days; it rarely comes back. */
export const NOT_FOUND_DAYS = 3;
/** Any other error (timeouts, rate limits, server errors) gets longer, since those are usually temporary. */
export const FAILING_DAYS = 14;
/** A single failed sync is never enough: at least this many in a row. */
export const MIN_FAILURES = 3;

export type SourceHealthInput = {
  enabled: boolean; consecutiveFailures: number; lastError: string | null; failingSince: string | null;
  lastSuccessAt: string | null; config: { provider: string };
};
export type Health = "healthy" | "failing" | "paused" | "pending";

export function sourceHealth(source: SourceHealthInput): Health {
  if (!source.enabled) return "paused";
  if (source.consecutiveFailures > 0) return "failing";
  return source.lastSuccessAt ? "healthy" : "pending";
}

/** When this source will be removed if it keeps failing, or null if it never will be (healthy, paused, a feed or a search). */
export function removalDue(source: SourceHealthInput): Date | null {
  if (!source.enabled || source.consecutiveFailures === 0 || !source.failingSince || !PRUNABLE_PROVIDERS.has(source.config.provider)) return null;
  const start = Date.parse(source.failingSince);
  if (!Number.isFinite(start)) return null;
  return new Date(start + (source.lastError === NOT_FOUND_ERROR ? NOT_FOUND_DAYS : FAILING_DAYS) * DAY);
}

/** True when the source should be removed now: past its date and failed at least MIN_FAILURES times in a row. */
export function shouldRemove(source: SourceHealthInput, now: Date): boolean {
  const due = removalDue(source);
  return due !== null && source.consecutiveFailures >= MIN_FAILURES && due.getTime() <= now.getTime();
}

/** The reason stored with a board Shortlist removed, shown in Settings. */
export function removalReason(source: SourceHealthInput): string {
  return source.lastError === NOT_FOUND_ERROR
    ? `The board wasn’t found for ${NOT_FOUND_DAYS} days.`
    : `It failed to sync for ${FAILING_DAYS} days.`;
}
