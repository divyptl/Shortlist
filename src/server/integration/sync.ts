import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { Candidate, OfflineError, SourceError, type SourceConfig } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import { listings, matches, origins, sources } from "../../db/schema";
import { alertImportStatus, enqueueListingMatch, enqueueProgramUpdate, LOWEST_ALERT_SCORE, mailboxReader } from "../../notifications";
import { programChanges } from "../../sources/programs";
import { listProfiles } from "../data/profiles";
import { canonicalKey, getAdapter, scoreListing, truncated } from "../../sources";
import { failure, rateLimited } from "./http";
import { NOT_FOUND_ERROR } from "../../shared/source-health";

type Config = z.infer<typeof SourceConfig>;
const minute = 60000;
/**
 * Company boards poll hourly; feeds and searches every six hours; Adzuna, whose free key has small call limits, and research
 * program pages, which change a few times a year on institute servers, every twelve.
 */
export const interval = (config: Config) => (COMPLETE_BOARDS.has(config.provider) ? 60 : config.provider === "adzuna" || config.provider === "program" ? 720 : 360) * minute;
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Stores one posting and scores it for every profile. With `alert`, a posting new to Shortlist that passes the profile's
 * email filters (70% or more by default), or is at a watched company (50% or more), is queued for email unless hidden;
 * a source's first sync passes false, so postings that were already open don't flood the inbox.
 */
function ingest(sourceId: string, candidate: z.infer<typeof Candidate>, seenAt: string, alert: boolean, provider: Config["provider"]) {
  const db = orm();
  const { externalId, ...fetched } = candidate;
  const key = canonicalKey(fetched);
  const origin = db.select().from(origins).where(and(eq(origins.sourceId, sourceId), eq(origins.externalId, externalId))).get();
  const existing = origin
    ? db.select().from(listings).where(eq(listings.id, origin.listingId)).get()
    : db.select().from(listings).where(eq(listings.canonicalKey, key)).get();
  // A source that fetches descriptions for only some postings (SmartRecruiters) leaves the rest empty; keep what was stored.
  const content = existing?.description && !fetched.description ? { ...fetched, description: existing.description, requirements: existing.requirements } : fetched;
  const id = existing?.id ?? randomUUID();
  // A research program is one listing whose page changes: new lines about applications or dates count as a change,
  // which moves it to the top of Jobs (by its posted time) and, after the first read, emails the profiles that want it.
  const program = provider === "program";
  const changes = program && existing ? programChanges(existing.description, content.description) : [];
  if (program) content.postedAt = !existing || changes.length ? seenAt : existing.postedAt ?? existing.firstSeenAt;
  const firstSeenAt = existing?.firstSeenAt ?? seenAt;
  if (existing) {
    db.update(listings).set({ ...content, lastSeenAt: seenAt, closedAt: null }).where(eq(listings.id, id)).run();
  } else {
    db.insert(listings).values({ ...content, id, canonicalKey: key, firstSeenAt, lastSeenAt: seenAt }).run();
  }
  db.insert(origins).values({ sourceId, externalId, listingId: id, url: candidate.url })
    .onConflictDoUpdate({ target: [origins.sourceId, origins.externalId], set: { url: candidate.url } }).run();
  for (const profile of listProfiles()) {
    const match = scoreListing(profile, content, program);
    const sortAt = content.postedAt ?? firstSeenAt;
    db.insert(matches).values({ ...match, profileId: profile.id, listingId: id, matchedAt: seenAt, sortAt })
      .onConflictDoUpdate({ target: [matches.profileId, matches.listingId], set: { ...match, sortAt } }).run();
    // The profile's email filters, watched companies and hidden lists decide; scores below 50%, the lowest minimum either uses, skip the lookup.
    if (alert && !existing && !program && match.score >= LOWEST_ALERT_SCORE) enqueueListingMatch(getDb(), profile.id, id, seenAt);
  }
  if (changes.length) {
    db.update(sources).set({ programChanges: JSON.stringify(changes) }).where(eq(sources.id, sourceId)).run();
    if (alert) enqueueProgramUpdate(getDb(), sourceId, id, seenAt, changes);
  }
}

export async function syncSource(id: string, fetcher: typeof fetch = fetch, resolveHost?: (hostname: string) => Promise<string[]>): Promise<Response> {
  const db = getDb();
  const started = Date.now();
  const claim = db.transaction(() => {
    const source = orm().select().from(sources).where(eq(sources.id, id)).get();
    if (!source) return failure("not_found", "Source was removed.");
    if (!source.enabled) return failure("conflict", "Enable this source before syncing.");
    const due = Math.max(Date.parse(source.nextPollAt), source.backoffUntil ? Date.parse(source.backoffUntil) : 0);
    if (started < due) return rateLimited("This source is cooling down.", due - started);
    orm().update(sources).set({ lastAttemptAt: iso(started), nextPollAt: iso(started + interval(source.config)) })
      .where(eq(sources.id, id)).run();
    return source;
  }).immediate();
  if (claim instanceof Response) return claim;

  const { config } = claim;
  const credentials = sourceCredentials(config);
  const alerts = config.provider === "email-alerts" && alertImportStatus().ready ? mailboxReader() : undefined;
  let processed = 0;
  const signal = AbortSignal.timeout(4 * minute);
  try {
    for await (const candidate of getAdapter(config.provider).fetch(config, { fetch: fetcher, signal, credentials, readMailbox: alerts, resolveHost })) {
      db.transaction(() => ingest(id, Candidate.parse(candidate), iso(started), claim.lastSuccessAt !== null, config.provider)).immediate();
      processed++;
    }
    orm().update(sources).set({ consecutiveFailures: 0, lastSuccessAt: iso(Date.now()), lastError: null, backoffUntil: null, failingSince: null })
      .where(eq(sources.id, id)).run();
    reconnected();
    const closed = COMPLETE_BOARDS.has(config.provider) && !truncated(signal) ? closeMissing(id, iso(Date.now())) : 0;
    return Response.json({ data: { processed, closed } });
  } catch (error) {
    if (error instanceof OfflineError) {
      // Not the source's fault: no backoff, no failure count (boards are removed after repeated failures), just try again soon.
      const retry = iso(Date.now() + OFFLINE_RETRY);
      orm().update(sources).set({ nextPollAt: retry, lastError: OFFLINE_ERROR }).where(eq(sources.id, id)).run();
      return failure("unavailable", OFFLINE_ERROR);
    }
    const failures = claim.consecutiveFailures + 1;
    const upstreamDelay = error instanceof SourceError && Number.isFinite(error.retryAfterMs) ? error.retryAfterMs ?? 0 : 0;
    const delay = Math.max(interval(config), Math.min(24 * 60 * minute, 2 ** Math.min(failures, 16) * minute), upstreamDelay);
    const resume = iso(Math.min(Date.now() + delay, Date.UTC(9999, 11, 31)));
    const message = missingSetup(config, credentials, alerts) ?? failureMessage(error, config.provider);
    orm().update(sources).set({ consecutiveFailures: failures, backoffUntil: resume, nextPollAt: resume, lastError: message,
      failingSince: claim.failingSince ?? iso(started) })
      .where(eq(sources.id, id)).run();
    return failure("unavailable", message);
  }
}

/** Provider keys come only from the environment; they are never stored with a source. */
function sourceCredentials(config: Config) {
  const env = process.env;
  if (config.provider === "adzuna" && env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY) return { appId: env.ADZUNA_APP_ID, appKey: env.ADZUNA_APP_KEY };
  if (config.provider === "usajobs" && env.USAJOBS_EMAIL && env.USAJOBS_API_KEY) return { appId: env.USAJOBS_EMAIL, appKey: env.USAJOBS_API_KEY };
  return undefined;
}

function missingSetup(config: Config, credentials: unknown, alerts: unknown): string | null {
  if (config.provider === "adzuna" && !credentials) return "Adzuna credentials are missing. Set ADZUNA_APP_ID and ADZUNA_APP_KEY in .env, then run docker compose up -d --force-recreate.";
  if (config.provider === "usajobs" && !credentials) return "USAJOBS credentials are missing. Set USAJOBS_EMAIL and USAJOBS_API_KEY in .env, then run docker compose up -d --force-recreate.";
  if (config.provider === "email-alerts" && !alerts) {
    const status = alertImportStatus();
    return status.enabled ? `Email alert import needs ${status.missing.join(", ")} in .env.` : "Email alert import is off. Set ALERT_IMPORT_ENABLED=true in .env and restart.";
  }
  if (config.provider === "email-alerts") return "Could not read the mailbox. Check the label name and the mail app password.";
  return null;
}

/**
 * Company boards list every open job, so a job missing from a full sync is evidence it closed. A sync the adapter marks as
 * truncated (it stopped at its page limit) is not full and closes nothing.
 */
const COMPLETE_BOARDS = new Set<string>(["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "recruitee"]);
const completeList = [...COMPLETE_BOARDS].map(name => "'" + name + "'").join(",");

/**
 * Closes listings this source used to list but did not return. A listing closes only when every source it came from is a
 * complete board whose latest attempt succeeded after the listing was last seen; feeds, searches and alerts never close it.
 * A later sync that sees the listing again reopens it.
 */
export function closeMissing(sourceId: string, now: string) {
  return getDb().prepare(`UPDATE listings SET closed_at=? WHERE closed_at IS NULL
    AND id IN (SELECT listing_id FROM origins WHERE source_id=?)
    AND NOT EXISTS (SELECT 1 FROM origins o JOIN sources s ON s.id=o.source_id WHERE o.listing_id=listings.id AND (
      json_extract(s.config,'$.provider') NOT IN (${completeList}) OR s.last_attempt_at IS NULL OR s.last_success_at IS NULL
      OR s.last_attempt_at<=listings.last_seen_at OR s.last_success_at<s.last_attempt_at))`).run(now, sourceId).changes;
}

export const OFFLINE_ERROR = "Shortlist couldn’t connect to the internet. It will try again in a few minutes.";
const OFFLINE_RETRY = 10 * minute;

/** A sync just reached the internet, so sources that failed only because the connection was down are due now. */
function reconnected() {
  const now = iso(Date.now());
  orm().update(sources).set({ nextPollAt: now }).where(and(eq(sources.lastError, OFFLINE_ERROR), eq(sources.enabled, true))).run();
}
const GENERIC_ERROR = "Sync failed. It will retry automatically; remove the source if it keeps failing.";

export async function syncDueSources() {
  const due = getDb().prepare(`SELECT id FROM sources WHERE enabled = 1 AND next_poll_at <= ?
    AND (backoff_until IS NULL OR backoff_until <= ?) ORDER BY next_poll_at LIMIT 8`);
  const now = iso(Date.now());
  for (const source of due.all(now, now) as { id: string }[]) await syncSource(source.id);
}

/** A short, actionable reason for a failed sync. Provider details stay out of the message. */
export function failureMessage(error: unknown, provider?: Config["provider"]) {
  const text = error instanceof SourceError ? error.message : "";
  if (provider === "program") {
    if (/HTTP 404|HTTP 410/.test(text)) return "This page wasn’t found. Check the link, or remove this program.";
    if (/HTTP 40[13]/.test(text)) return "This website refused Shortlist’s visit. Check the page yourself, or try another page for the program.";
    // The page reader's own messages already say what to do.
    if (text && !/HTTP \d|aborted|timed? ?out|too large/i.test(text)) return text;
  }
  if (/HTTP 404/.test(text)) return NOT_FOUND_ERROR;
  if (/HTTP 429/.test(text)) return "The provider asked Shortlist to slow down. It will retry automatically.";
  if (/HTTP 5\d\d|aborted|timed? ?out/i.test(text)) return "The provider didn’t respond in time. It will retry automatically.";
  if (/too large/.test(text)) return "This board returned more data than Shortlist accepts. Remove it or try again later.";
  return GENERIC_ERROR;
}
