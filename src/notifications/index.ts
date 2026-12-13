import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { MailStatus, MailTestOutcome, ProfileData } from "../contracts/types";
import { MailError, mailFailureMessage, mailReadiness, type Notice, sendMail } from "./mail";
export { mailReadinessLine } from "./mail";
import { beforeSlot, DAY, digestDate, eventWindow, local, nextPermitted, type Prefs } from "./time";
import { alertAllowed, alertSettings, alertTitleAllowed, LOWEST_ALERT_SCORE, topFloor } from "./alerts";
export { alertAllowed, alertSettings, alertTitleAllowed, LOWEST_ALERT_SCORE, topFloor } from "./alerts";
export { renderCalendar } from "./calendar";
export { alertImportStatus, mailboxReader } from "./imap";

type DB = Database.Database;
type ProfileRow = { id: string; settings: string; created_at: string };
type Payload = { subject: string; occurrence: string; window?: string; listings?: string[]; summary?: boolean };
type Row = { id: string; profile_id: string; dedupe_key: string; kind: string; payload: string; attempts: number };
type Event = { id: string; kind: string; starts_at: string; title: string; company: string; url: string | null };
type App = { id: string; moved_at: string; since: string; version: number; stage: string; title: string; company: string; url: string | null };
type Closed = { id: string; closed_at: string; title: string; company: string; url: string | null };
const active = "('Applied','Online Assessment','Interviewing')";
const open = "('Saved','Applied','Online Assessment','Interviewing','Offer')";
const eventSelect = `SELECT e.id,e.kind,e.starts_at,l.title,l.company,l.url FROM events e JOIN applications a
  ON a.id=e.application_id JOIN listings l ON l.id=a.listing_id WHERE a.stage IN ${open} AND a.profile_id=?`;
// since: the last stage change or recorded follow-up, whichever is later. Follow-up reminders count from it.
const appSelect = `SELECT a.id,a.moved_at,max(a.moved_at,coalesce(a.followed_up_at,'')) AS since,a.version,a.stage,l.title,l.company,l.url FROM applications a
  JOIN listings l ON l.id=a.listing_id WHERE a.stage IN ${active} AND a.profile_id=?`;
const closedSelect = `SELECT a.id,l.closed_at,l.title,l.company,l.url FROM applications a JOIN listings l ON l.id=a.listing_id
  WHERE a.stage='Saved' AND l.closed_at IS NOT NULL AND a.profile_id=?`;
const pending = "sent_at IS NULL AND (claimed_until IS NULL OR claimed_until<=?)";

function prefs(row: ProfileRow): Prefs { return (JSON.parse(row.settings) as ProfileData).preferences; }
/** Whether the profile has skills to compare, the same test scoring uses before it credits skills. */
function skilled(row: ProfileRow) {
  const s = JSON.parse(row.settings) as Partial<ProfileData>;
  return !!(s.skills?.length || s.resume?.skills.length);
}
function profile(db: DB, id: string) {
  return db.prepare("SELECT * FROM profiles WHERE id=?").get(id) as ProfileRow | undefined;
}
function queue(db: DB, pid: string, kind: string, payload: Payload, due: string) {
  const key = JSON.stringify([pid, kind, payload.subject, payload.occurrence]);
  return db.prepare(`INSERT INTO deliveries(id,profile_id,dedupe_key,kind,payload,due_at)
    VALUES(?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO NOTHING`).run(randomUUID(), pid, key, kind, JSON.stringify(payload), due);
}

/** Queues an email for a newly found listing when it passes the profile's email filters. They are checked again at send time. */
export function enqueueListingMatch(db: DB, profileId: string, listingId: string, matchedAt: string) {
  const row = profile(db, profileId);
  if (!row || !prefs(row).email) return;
  const l = db.prepare("SELECT l.title,m.score FROM listings l JOIN matches m ON m.listing_id=l.id WHERE m.profile_id=? AND l.id=?")
    .get(profileId, listingId) as { title: string; score: number } | undefined;
  if (l && alertAllowed(prefs(row), l, l.score)) queue(db, profileId, "listing", { subject: listingId, occurrence: matchedAt }, matchedAt);
}

function ghost(db: DB, pid: string, app: App, cutoff: string, now: string) {
  const updated = db.prepare(`UPDATE applications SET stage='Ghosted',version=version+1,moved_at=? WHERE
    id=? AND profile_id=? AND version=? AND stage=? AND stage IN ${active} AND moved_at<=?
    AND NOT EXISTS (SELECT 1 FROM events WHERE application_id=? AND kind IN ('interview','assessment') AND starts_at>=?)`)
    .run(now, app.id, pid, app.version, app.stage, cutoff, app.id, now);
  if (updated.changes) db.prepare('INSERT INTO transitions(id,application_id,"from","to",actor,at) VALUES(?,?,?,?,?,?)')
    .run(randomUUID(), app.id, app.stage, "Ghosted", "scheduler", now);
  return !!updated.changes;
}

function plan(db: DB, row: ProfileRow, now: string) {
  const p = prefs(row), ms = Date.parse(now);
  const followCutoff = new Date(ms - p.followUpDays * DAY).toISOString();
  const ghostCutoff = p.ghostAfterDays === null ? null : new Date(ms - p.ghostAfterDays * DAY).toISOString();
  for (const app of db.prepare(appSelect + " AND a.moved_at<=?").all(row.id,
    ghostCutoff && ghostCutoff > followCutoff ? ghostCutoff : followCutoff) as App[]) {
    if (ghostCutoff && app.moved_at <= ghostCutoff && ghost(db, row.id, app, ghostCutoff, now)) continue;
    if (p.email && app.since <= followCutoff) queue(db, row.id, "follow", { subject: app.id, occurrence: app.since }, now);
  }
  if (!p.email) {
    db.prepare("UPDATE deliveries SET sent_at=?,last_error='Disabled' WHERE profile_id=? AND sent_at IS NULL").run(now, row.id);
    return;
  }
  if (p.notifyClosed !== false) {
    // Only recent closures, so turning this on or upgrading does not send a backlog.
    const recent = new Date(ms - 7 * DAY).toISOString();
    for (const app of db.prepare(closedSelect + " AND l.closed_at>?").all(row.id, recent) as Closed[]) {
      queue(db, row.id, "closed", { subject: app.id, occurrence: app.closed_at }, now);
    }
  }
  const horizon = new Date(ms + 9 * DAY).toISOString();
  for (const e of db.prepare(eventSelect + " AND e.starts_at>? AND e.starts_at<?").all(row.id, now, horizon) as Event[]) {
    const window = eventWindow(e.kind, e.starts_at, now, p.timezone);
    if (window) queue(db, row.id, "event", { subject: e.id, occurrence: e.starts_at + "/" + window, window }, now);
  }
  const weeklySlot = digestDate(now, p.timezone, true);
  const discoverySlot = digestDate(now, p.timezone, p.frequency === "weekly");
  const summaryDue = beforeSlot(row.created_at, weeklySlot, p.timezone);
  const combined = p.frequency === "weekly" || (p.frequency === "daily" && weeklySlot === discoverySlot);
  if (p.frequency !== "instant") {
    const listings = (db.prepare("SELECT id,payload FROM deliveries WHERE profile_id=? AND kind='listing' AND sent_at IS NULL")
      .all(row.id) as Row[]).filter(r => beforeSlot((JSON.parse(r.payload) as Payload).occurrence, discoverySlot, p.timezone));
    const summary = summaryDue && combined && !hasSummary(db, row.id, weeklySlot);
    if (listings.length || summary) {
      const payload = { subject: p.frequency, occurrence: discoverySlot, listings: listings.map(r => (JSON.parse(r.payload) as Payload).subject), summary };
      if (queue(db, row.id, "digest", payload, now).changes) {
        const fold = db.prepare("UPDATE deliveries SET sent_at=?,last_error='Included in digest' WHERE id=?");
        listings.forEach(r => fold.run(now, r.id));
      }
    }
  }
  if (summaryDue && !hasSummary(db, row.id, weeklySlot)) queue(db, row.id, "summary", { subject: "weekly", occurrence: weeklySlot, summary: true }, now);
  // A ranked list separate from the digest, which only carries new matches at or above the email minimum.
  const topSlot = digestDate(now, p.timezone, false);
  if (p.dailyTopMatches && beforeSlot(row.created_at, topSlot, p.timezone)) queue(db, row.id, "top", { subject: "top", occurrence: topSlot }, now);
}

function hasSummary(db: DB, id: string, slot: string) {
  return db.prepare(`SELECT 1 FROM deliveries WHERE profile_id=? AND kind IN ('summary','digest')
    AND json_extract(payload,'$.summary')=1 AND json_extract(payload,'$.occurrence')=? LIMIT 1`).get(id, slot);
}

type Listed = { title: string; company: string; location: string | null; url: string | null; score: number; fit: string };
/** Without profile skills nothing was compared, so the label asks for skills instead of reporting none matched. */
function listingLabel(l: Listed, hasSkills: boolean) {
  const fit = JSON.parse(l.fit) as { met: string[]; total: number };
  const skills = !fit.total ? "" : hasSkills ? " · you have " + fit.met.length + " of " + fit.total + " listed skills"
    : " · add skills to compare against " + fit.total + " listed";
  return l.title + " at " + l.company + (l.location ? " · " + l.location : "") + " · " + l.score + "% match" + skills;
}

type Open = Listed & { id: string; sort_at: string };
/** Open matched listings that pass the email filters now, best score first, then newest. */
function emailable(db: DB, pid: string, ids: string[], p: Prefs) {
  const get = db.prepare(`SELECT l.id,l.title,l.company,l.location,l.url,m.score,m.fit,m.sort_at FROM listings l JOIN matches m ON m.listing_id=l.id
    WHERE m.profile_id=? AND l.id=? AND l.closed_at IS NULL`);
  return [...new Set(ids)].flatMap(id => {
    const l = get.get(pid, id) as Open | undefined;
    return l && alertAllowed(p, l, l.score) ? [l] : [];
  }).sort((a, b) => b.score - a.score || b.sort_at.localeCompare(a.sort_at) || a.id.localeCompare(b.id));
}

function listingItem(db: DB, l: Open, hasSkills: boolean) {
  const origins = db.prepare(`SELECT DISTINCT json_extract(s.config,'$.provider') AS provider, o.url
    FROM origins o JOIN sources s ON s.id=o.source_id WHERE o.listing_id=? ORDER BY provider, o.url`)
    .all(l.id) as { provider: string; url: string }[];
  const label = listingLabel(l, hasSkills);
  return origins.length ? origins.map(origin => ({
    label: label + " via " + origin.provider[0]!.toUpperCase() + origin.provider.slice(1), url: origin.url,
  })) : [{ label, url: l.url }];
}

/**
 * Up to ten open, untracked listings first seen this week, scoring at least the top floor (50%, or a raised
 * email minimum) and passing the title filters. Listings already sent in an earlier top-matches email sort
 * after unsent ones, so repeats only fill the list. The chosen ids are written to the delivery so later
 * emails can tell what was sent.
 */
function topItems(db: DB, r: Row, now: string, p: Prefs, hasSkills: boolean) {
  const ms = Date.parse(now), week = new Date(ms - 7 * DAY).toISOString(), day = new Date(ms - DAY).toISOString();
  const rows = (db.prepare(`SELECT l.id,l.title,l.company,l.location,m.score,m.fit,l.first_seen_at AS seen,
    coalesce(l.url,(SELECT o.url FROM origins o WHERE o.listing_id=l.id ORDER BY o.url LIMIT 1)) AS url
    FROM matches m JOIN listings l ON l.id=m.listing_id WHERE m.profile_id=? AND m.score>=? AND l.closed_at IS NULL AND l.first_seen_at>?
    AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.profile_id=m.profile_id AND a.listing_id=l.id)
    ORDER BY l.id IN (SELECT j.value FROM deliveries d, json_each(d.payload,'$.listings') j WHERE d.profile_id=m.profile_id
      AND d.kind='top' AND d.id<>? AND d.sent_at IS NOT NULL AND d.last_error IS NULL), m.score DESC, m.sort_at DESC, l.id`)
    .all(r.profile_id, topFloor(p), week, r.id) as (Listed & { id: string; seen: string })[])
    .filter(l => alertTitleAllowed(p, l.title)).slice(0, 10);
  db.prepare("UPDATE deliveries SET payload=json_set(payload,'$.listings',json(?)) WHERE id=?").run(JSON.stringify(rows.map(l => l.id)), r.id);
  return rows.map(l => ({ label: (l.seen > day ? "New · " : "") + listingLabel(l, hasSkills), url: l.url }));
}

/**
 * Tries email filters on the open listings first seen in the last week that score at least the lowest allowed
 * minimum, with the same rule the notifier uses. `examples` are the best few titles that would be emailed.
 */
export function alertPreview(db: DB, profileId: string, filters: Parameters<typeof alertAllowed>[0], now = new Date()) {
  const days = 7, since = new Date(now.getTime() - days * DAY).toISOString();
  const rows = db.prepare(`SELECT l.title,m.score FROM matches m JOIN listings l ON l.id=m.listing_id
    WHERE m.profile_id=? AND m.score>=? AND l.closed_at IS NULL AND l.first_seen_at>? ORDER BY m.score DESC, m.sort_at DESC, l.id`)
    .all(profileId, LOWEST_ALERT_SCORE, since) as { title: string; score: number }[];
  const passing = rows.filter(l => alertAllowed(filters, l, l.score));
  return { days, matching: rows.length, emailed: passing.length, examples: [...new Set(passing.map(l => l.title))].slice(0, 5) };
}

function summaryItems(db: DB, pid: string, now: string, p: Prefs) {
  const since = new Date(Date.parse(now) - 7 * DAY).toISOString(), until = new Date(Date.parse(now) + 7 * DAY).toISOString();
  const counts = db.prepare(`SELECT (SELECT count(*) FROM applications WHERE profile_id=? AND created_at>? AND created_at<=?) newApps,
    (SELECT count(DISTINCT a.id) FROM transitions t JOIN applications a ON a.id=t.application_id
    WHERE a.profile_id=? AND t.at>? AND t.at<=? AND t."to" IN ('Online Assessment','Interviewing','Offer','Accepted','Rejected')) responses`)
    .get(pid, since, now, pid, since, now) as { newApps: number; responses: number };
  const events = db.prepare(eventSelect + " AND e.starts_at>? AND e.starts_at<=? ORDER BY e.starts_at").all(pid, now, until) as Event[];
  return [{ label: counts.newApps + " new applications · " + counts.responses + " responses · " + events.length + " upcoming events" },
    ...events.map(e => eventItem(e, p))];
}

function eventItem(e: Event, p: Prefs) {
  const when = local(e.starts_at, p.timezone);
  return { label: e.kind + " · " + e.title + " at " + e.company + " · " + when.date + " " + when.clock + " (" + p.timezone + ")", url: e.url };
}

function notice(db: DB, r: Row, p: Prefs, now: string, hasSkills: boolean): Notice | null {
  const data = JSON.parse(r.payload) as Payload, pid = r.profile_id;
  if (r.kind === "event") {
    const e = db.prepare(eventSelect + " AND e.id=?").get(pid, data.subject) as Event | undefined;
    if (!e || data.occurrence !== e.starts_at + "/" + data.window || eventWindow(e.kind, e.starts_at, now, p.timezone) !== data.window) return null;
    return { subject: "Upcoming " + e.kind, items: [eventItem(e, p)] };
  }
  if (r.kind === "follow") {
    const app = db.prepare(appSelect + " AND a.id=?").get(pid, data.subject) as App | undefined;
    if (!app || app.since !== data.occurrence || Date.parse(now) - Date.parse(app.since) < p.followUpDays * DAY) return null;
    return { subject: "Time to follow up", items: [{ label: app.title + " at " + app.company + " · " + app.stage, url: app.url }] };
  }
  if (r.kind === "closed") {
    const app = db.prepare(closedSelect + " AND a.id=?").get(pid, data.subject) as Closed | undefined;
    if (!app || app.closed_at !== data.occurrence || p.notifyClosed === false) return null;
    return { subject: "A saved posting closed", items: [{ label: app.title + " at " + app.company
      + " is no longer listed on its job board. Check the company site, or mark it Withdrawn in Shortlist.", url: app.url }] };
  }
  if (r.kind === "top") {
    // Only today's slot is sent, so days queued while mail was down do not arrive as a burst.
    const items = p.dailyTopMatches && data.occurrence === digestDate(now, p.timezone, false) ? topItems(db, r, now, p, hasSkills) : [];
    return items.length ? { subject: "Your top matches today", items } : null;
  }
  const found = emailable(db, pid, r.kind === "listing" ? [data.subject] : data.listings ?? [], p);
  const shown = r.kind === "digest" ? found.slice(0, alertSettings(p).maxItems) : found;
  const items: Notice["items"] = shown.flatMap(l => listingItem(db, l, hasSkills));
  if (found.length > shown.length) items.push({ label: "And " + (found.length - shown.length) + " more on the Jobs page in Shortlist" });
  if (data.summary) items.unshift(...summaryItems(db, pid, now, p));
  if (!items.length) return null;
  if (r.kind === "listing") {
    const l = db.prepare("SELECT title,company FROM listings WHERE id=?").get(data.subject) as { title: string; company: string };
    return { subject: "New posting: " + l.title + " at " + l.company, items };
  }
  return { subject: data.summary ? "Your weekly Shortlist summary" : "New postings that match you", items };
}

type Outcome = z.infer<typeof MailTestOutcome>;
type Env = Readonly<Record<string, string | undefined>>;

function recordMailTest(db: DB, outcome: Outcome) {
  db.prepare("UPDATE workspace SET mail_last_test=? WHERE singleton=1").run(JSON.stringify(outcome));
}

/** Sends a test to the profile recipient and keeps the outcome, without the address, for the status panel. */
export async function sendTestEmail(db: DB, profileId: string, send?: typeof sendMail, clock = () => new Date(), env: Env = process.env) {
  const deliver = send ?? ((to: string, key: string, notice: Notice) => sendMail(to, key, notice, env));
  const row = profile(db, profileId);
  const recipient = row && prefs(row).email;
  const readiness = mailReadiness(env);
  const at = () => clock().toISOString();
  try {
    if (!recipient) throw new MailError("no_recipient", mailFailureMessage("no_recipient", readiness.transport));
    if (!readiness.configured) throw new MailError("not_configured", mailFailureMessage("not_configured", readiness.transport, readiness.missing));
    const result = await deliver(recipient, randomUUID(), { subject: "Shortlist test email", items: [{ label: "Your Shortlist email notifications are connected." }] });
    recordMailTest(db, { status: "accepted", at: at(), provider: result.provider, reason: null,
      message: `Accepted by ${result.provider}. Check the inbox and spam folder.` });
    return result;
  } catch (error) {
    const failure = error instanceof MailError ? error : new MailError("provider_rejected", mailFailureMessage("provider_rejected", readiness.transport));
    recordMailTest(db, { status: "failed", at: at(), provider: readiness.provider, reason: failure.reason, message: failure.message });
    throw failure;
  }
}

export function mailStatus(db: DB, profileId: string, env: Env = process.env): z.infer<typeof MailStatus> {
  const row = profile(db, profileId);
  const stored = db.prepare("SELECT mail_last_test AS value FROM workspace WHERE singleton=1").get() as { value: string | null } | undefined;
  const { transport, provider, configured, missing } = mailReadiness(env);
  return { transport, provider, configured, missing, recipientSet: !!(row && prefs(row).email),
    lastTest: stored?.value ? JSON.parse(stored.value) as Outcome : null };
}

const LEASE_MS = 120_000;
function holdLease(db: DB, owner: string, now: string) {
  return !!db.prepare(`INSERT INTO leases(name,owner,expires_at) VALUES('notifications',?,?)
    ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at
    WHERE leases.owner=excluded.owner OR leases.expires_at<=?`).run(owner, new Date(Date.parse(now) + LEASE_MS).toISOString(), now).changes;
}

function claim(db: DB, owner: string, now: string) {
  return db.transaction(() => {
    if (!holdLease(db, owner, now)) return;
    const row = db.prepare(`SELECT d.* FROM deliveries d JOIN profiles p ON p.id=d.profile_id WHERE ${pending}
      AND due_at<=? AND (kind<>'listing' OR json_extract(p.settings,'$.preferences.frequency')='instant')
      ORDER BY due_at,d.id LIMIT 1`).get(now, now) as Row | undefined;
    if (!row) return;
    const holder = profile(db, row.profile_id)!, p = prefs(holder);
    const content = p.email && notice(db, row, p, now, skilled(holder));
    if (!content || !p.email) {
      db.prepare("UPDATE deliveries SET sent_at=?,last_error='No longer eligible',claimed_by=NULL,claimed_until=NULL WHERE id=?").run(now, row.id);
      return { skipped: true } as const;
    }
    const allowed = nextPermitted(Date.parse(now), p);
    if (allowed !== now) {
      db.prepare("UPDATE deliveries SET due_at=?,claimed_by=NULL,claimed_until=NULL WHERE id=?").run(allowed, row.id);
      return { skipped: true } as const;
    }
    db.prepare("UPDATE deliveries SET claimed_by=?,claimed_until=?,attempts=attempts+1 WHERE id=?")
      .run(owner, new Date(Date.parse(now) + LEASE_MS).toISOString(), row.id);
    return { skipped: false, row, recipient: p.email, content } as const;
  }).immediate();
}

const realTransportReady = () => mailReadiness().configured;
/**
 * Plans due work every tick. While mail is not ready, deliveries stay pending: nothing is claimed,
 * so no retry attempts or backoff accrue. A custom sender is assumed ready unless `ready` says otherwise.
 */
export async function tick(db: DB, owner: string, clock = () => new Date(),
  send: (to: string, key: string, notice: Notice) => Promise<unknown> = sendMail,
  ready: () => boolean = send === (sendMail as unknown) ? realTransportReady : () => true) {
  const now = clock().toISOString();
  const elected = db.transaction(() => {
    if (!holdLease(db, owner, now)) return false;
    for (const p of db.prepare("SELECT * FROM profiles").all() as ProfileRow[]) plan(db, p, now);
    return true;
  }).immediate();
  if (!elected) return false;
  if (!ready()) return true;
  for (let i = 0; i < 250; i++) {
    const work = claim(db, owner, clock().toISOString());
    if (!work) break;
    if (work.skipped) continue;
    try {
      await send(work.recipient, work.row.dedupe_key, work.content);
      db.prepare("UPDATE deliveries SET sent_at=?,claimed_by=NULL,claimed_until=NULL,last_error=NULL WHERE id=? AND claimed_by=?")
        .run(clock().toISOString(), work.row.id, owner);
    } catch {
      const retry = clock().getTime() + Math.min(360, 2 ** Math.min(10, work.row.attempts)) * 60_000;
      db.prepare("UPDATE deliveries SET due_at=?,claimed_by=NULL,claimed_until=NULL,last_error='Mail delivery failed' WHERE id=? AND claimed_by=?")
        .run(new Date(retry).toISOString(), work.row.id, owner);
    }
  }
  return true;
}

export function startScheduler(db: DB, syncDueSources: () => Promise<unknown>) {
  const owner = randomUUID();
  let running = false, stopped = false;
  async function run() {
    if (running || stopped) return;
    running = true;
    const renew = setInterval(() => {
      try {
        const now = new Date();
        const until = new Date(now.getTime() + LEASE_MS).toISOString();
        db.prepare("UPDATE leases SET expires_at=? WHERE name='notifications' AND owner=? AND expires_at>?")
          .run(until, owner, now.toISOString());
        db.prepare("UPDATE deliveries SET claimed_until=? WHERE claimed_by=? AND sent_at IS NULL").run(until, owner);
      } catch { /* A temporary database lock can be retried at the next renewal. */ }
    }, 30_000);
    renew.unref();
    try {
      if (await tick(db, owner) && !stopped && holdLease(db, owner, new Date().toISOString())) await syncDueSources();
    } catch { console.error("Shortlist scheduler could not finish this tick."); }
    finally {
      clearInterval(renew);
      running = false;
      if (stopped) release();
    }
  }
  function release() {
    db.prepare("DELETE FROM leases WHERE name='notifications' AND owner=?").run(owner);
  }
  const timer = setInterval(() => { void run(); }, 60_000);
  timer.unref();
  void run();
  return () => { stopped = true; clearInterval(timer); if (!running) release(); };
}
