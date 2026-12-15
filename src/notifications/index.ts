import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { MailStatus, MailTestOutcome, ProfileData } from "../contracts/types";
import { bestSource, monthlyReport } from "../server/data/reports";
import { type Item, MailError, mailFailureMessage, mailReadiness, type Notice, sendMail } from "./mail";
export { mailReadinessLine } from "./mail";
import { beforeSlot, DAY, digestDate, eventWindow, local, monthSlot, nextPermitted, type Prefs } from "./time";
import { alertAllowed, alertSettings, alertTitleAllowed, LOWEST_ALERT_SCORE, topFloor, watchAllowed } from "./alerts";
export { alertAllowed, alertSettings, alertTitleAllowed, LOWEST_ALERT_SCORE, topFloor, watchAllowed, watchedCompany, WATCH_MIN_SCORE } from "./alerts";
import { registerCompanyKey, visibleSql } from "../server/data/visibility";
import { companyKey } from "../shared/company-key";
import { titleWords } from "../shared/titles";
import { opportunity } from "../sources";
export { renderCalendar } from "./calendar";
export { alertImportStatus, mailboxReader } from "./imap";

type DB = Database.Database;
type ProfileRow = { id: string; settings: string; created_at: string };
type Payload = { subject: string; occurrence: string; window?: string; listings?: string[]; summary?: boolean; lines?: string[] };
type Program = { id: string; enabled: number; config: string; deadline: string | null };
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
/** Stored settings are read without parsing; profiles saved before the report setting existed get the monthly report. */
const reportFrequency = (p: Prefs) => (p as Partial<Prefs>).reportFrequency ?? "monthly";
const profileName = (row: ProfileRow) => (JSON.parse(row.settings) as Partial<ProfileData>).name ?? "Profile";
/** Whether the profile has skills to compare, the same test scoring uses before it credits skills. */
function skilled(row: ProfileRow) {
  const s = JSON.parse(row.settings) as Partial<ProfileData>;
  return !!(s.skills?.length || s.resume?.skills.length);
}
/**
 * Whether a listing is a type the profile looks for, the rule for every job email. Scoring gives a posting that states no
 * type half credit, which is right for browsing but not for an inbox: an internship says so, so a posting whose type and
 * title name none is an ordinary job and is emailed only to profiles open to full-time work.
 */
function wantsType(row: ProfileRow, l: { title: string; opportunity: string | null }) {
  const wanted = (JSON.parse(row.settings) as Partial<ProfileData>).opportunities as string[] | undefined;
  return !wanted?.length || wanted.includes(l.opportunity ?? opportunity(l.title) ?? "full-time");
}
/** The same company, title and place is one posting to the reader, even when a feed lists it under several ids. */
const postingKey = (l: { title: string; company: string; location: string | null }) =>
  JSON.stringify([companyKey(l.company), titleWords(l.title), titleWords(l.location ?? "")]);
/** The first of each posting, in order. */
function distinct<T>(items: T[], key: (item: T) => string) {
  const seen = new Set<string>();
  return items.filter(item => !seen.has(key(item)) && seen.add(key(item)));
}
function profile(db: DB, id: string) {
  return db.prepare("SELECT * FROM profiles WHERE id=?").get(id) as ProfileRow | undefined;
}
function queue(db: DB, pid: string, kind: string, payload: Payload, due: string) {
  const key = JSON.stringify([pid, kind, payload.subject, payload.occurrence]);
  return db.prepare(`INSERT INTO deliveries(id,profile_id,dedupe_key,kind,payload,due_at)
    VALUES(?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO NOTHING`).run(randomUUID(), pid, key, kind, JSON.stringify(payload), due);
}

/**
 * Queues emails for a newly found listing the profile has not hidden. A posting at a watched company queues a 'watch'
 * email, sent at once whatever the frequency; one passing the email filters queues a 'listing' email for the instant
 * email or the digest. Both are queued even with instant emails, so a switch to a digest before sending still lists the
 * posting; everything pending is sent as one email (see batch). Everything is checked again at send time.
 */
export function enqueueListingMatch(db: DB, profileId: string, listingId: string, matchedAt: string) {
  const row = profile(db, profileId);
  if (!row || !prefs(row).email) return;
  const p = prefs(row);
  const l = registerCompanyKey(db).prepare(`SELECT l.id,l.title,l.company,l.opportunity,m.score FROM listings l JOIN matches m ON m.listing_id=l.id
    WHERE m.profile_id=? AND l.id=? AND ${visibleSql("m.profile_id", "l")}`)
    .get(profileId, listingId) as { id: string; title: string; company: string; opportunity: string | null; score: number } | undefined;
  if (!l || !wantsType(row, l)) return;
  const watch = watchAllowed(p, l, l.score);
  if (watch) queue(db, profileId, "watch", { subject: listingId, occurrence: matchedAt }, matchedAt);
  if (alertAllowed(p, l, l.score)) queue(db, profileId, "listing", { subject: listingId, occurrence: matchedAt }, matchedAt);
}

/** Research program emails go to profiles that look for research or internships. */
function wantsPrograms(row: ProfileRow) {
  const opportunities = (JSON.parse(row.settings) as Partial<ProfileData>).opportunities ?? [];
  return opportunities.includes("research") || opportunities.includes("internship");
}
const programRow = (db: DB, id: string) => db.prepare(`SELECT id,enabled,config,deadline FROM sources WHERE id=?
  AND json_extract(config,'$.provider')='program'`).get(id) as Program | undefined;
const programConfig = (row: Program) => JSON.parse(row.config) as { url: string; name: string; institute: string };

/**
 * Queues an email about new text on a watched research program's page for every profile with email that looks for
 * research or internships and has not hidden the program. Profiles sharing an address get one email (see batch).
 */
export function enqueueProgramUpdate(db: DB, sourceId: string, listingId: string, at: string, lines: string[]) {
  for (const row of db.prepare("SELECT * FROM profiles ORDER BY created_at,id").all() as ProfileRow[]) {
    if (!prefs(row).email || !wantsPrograms(row)) continue;
    const visible = registerCompanyKey(db).prepare(`SELECT 1 FROM listings l JOIN matches m ON m.listing_id=l.id
      WHERE m.profile_id=? AND l.id=? AND ${visibleSql("m.profile_id", "l")}`).get(row.id, listingId);
    if (visible) queue(db, row.id, "program", { subject: sourceId, occurrence: sourceId + "@" + at, lines: lines.slice(0, 10) }, at);
  }
}

/** Days from the profile's local today to a YYYY-MM-DD deadline: 0 on the day, negative once it passed. */
function daysLeft(deadline: string, now: string, timezone: string) {
  return Math.round((Date.parse(deadline) - Date.parse(local(now, timezone).date)) / DAY);
}
/** "week" from 7 days before the deadline, "day" on the day before and the day itself; null otherwise. */
function deadlineWindow(deadline: string, now: string, timezone: string): "week" | "day" | null {
  const days = daysLeft(deadline, now, timezone);
  return days < 0 || days > 7 ? null : days <= 1 ? "day" : "week";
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
  if (wantsPrograms(row)) {
    const programs = db.prepare(`SELECT id,enabled,config,deadline FROM sources WHERE enabled=1 AND deadline IS NOT NULL
      AND json_extract(config,'$.provider')='program'`).all() as Program[];
    for (const program of programs) {
      const window = deadlineWindow(program.deadline!, now, p.timezone);
      if (window) queue(db, row.id, "deadline", { subject: program.id, occurrence: program.id + "/" + program.deadline + "/" + window, window }, now);
    }
  }
  const horizon = new Date(ms + 9 * DAY).toISOString();
  for (const e of db.prepare(eventSelect + " AND e.starts_at>? AND e.starts_at<?").all(row.id, now, horizon) as Event[]) {
    const window = eventWindow(e.kind, e.starts_at, now, p.timezone);
    if (window) queue(db, row.id, "event", { subject: e.id, occurrence: e.starts_at + "/" + window, window }, now);
  }
  const weeklySlot = digestDate(now, p.timezone, true);
  const discoverySlot = digestDate(now, p.timezone, p.frequency === "weekly");
  const report = reportFrequency(p);
  const summaryDue = report === "weekly" && beforeSlot(row.created_at, weeklySlot, p.timezone);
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
  // Due from the digest time on the 1st. Queued only in the month's first week, so an upgrade or a switch to monthly
  // mid-month does not send last month's report late; a profile created after the slot waits for the next month.
  const reportSlot = monthSlot(now, p.timezone);
  if (report === "monthly" && digestDate(now, p.timezone, false) < reportSlot.slice(0, 8) + "08" && beforeSlot(row.created_at, reportSlot, p.timezone)) {
    queue(db, row.id, "report", { subject: "monthly", occurrence: reportSlot }, now);
  }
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

type Open = Listed & { id: string; opportunity: string | null; sort_at: string };
const openMatch = `SELECT l.id,l.title,l.company,l.location,l.opportunity,l.url,m.score,m.fit,m.sort_at FROM listings l JOIN matches m ON m.listing_id=l.id
  WHERE m.profile_id=? AND l.id=? AND l.closed_at IS NULL AND ${visibleSql("m.profile_id", "l")}`;
/** Open matched listings, not hidden or emailed before, of a wanted type that pass the email filters now, best score first, then newest. */
function emailable(db: DB, holder: ProfileRow, ids: string[], now: string) {
  const get = registerCompanyKey(db).prepare(openMatch), p = prefs(holder);
  return distinct([...new Set(ids)].flatMap(id => {
    const l = get.get(holder.id, id) as Open | undefined;
    return l && wantsType(holder, l) && alertAllowed(p, l, l.score) && !repost(db, holder.id, l, ["listing"], ids, now) ? [l] : [];
  }).sort((a, b) => b.score - a.score || b.sort_at.localeCompare(a.sort_at) || a.id.localeCompare(b.id)), postingKey);
}

const REPOST_DAYS = 30;
/**
 * Whether the same posting under another id was already emailed to the profile in the last month. `kinds` are the
 * deliveries that count, and `own` the listings of the email being written, which never count against each other.
 */
function repost(db: DB, pid: string, l: Open, kinds: string[], own: string[], now: string) {
  const sent = registerCompanyKey(db).prepare(`SELECT o.title,o.company,o.location FROM deliveries d JOIN listings o ON o.id=json_extract(d.payload,'$.subject')
    WHERE d.profile_id=? AND d.kind IN (SELECT value FROM json_each(?)) AND d.sent_at>?
    AND (d.last_error IS NULL OR d.last_error='Included in digest' OR d.last_error LIKE 'Combined with %')
    AND o.id<>? AND o.id NOT IN (SELECT value FROM json_each(?)) AND company_key(o.company)=?`)
    .all(pid, JSON.stringify(kinds), new Date(Date.parse(now) - REPOST_DAYS * DAY).toISOString(), l.id, JSON.stringify(own), companyKey(l.company)) as Open[];
  const key = postingKey(l);
  return sent.some(other => postingKey(other) === key);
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
 * Up to ten open, untracked, unhidden listings first seen this week, scoring at least the top floor (50%, or a raised
 * email minimum), of a wanted type and passing the title filters. Listings already sent in an earlier top-matches email sort
 * after unsent ones, so repeats only fill the list. The chosen ids are written to the delivery so later
 * emails can tell what was sent.
 */
function topEntries(db: DB, r: Row, now: string, holder: ProfileRow, hasSkills: boolean): Entry[] {
  const p = prefs(holder);
  const ms = Date.parse(now), week = new Date(ms - 7 * DAY).toISOString(), day = new Date(ms - DAY).toISOString();
  const rows = distinct((registerCompanyKey(db).prepare(`SELECT l.id,l.title,l.company,l.location,l.opportunity,m.score,m.fit,l.first_seen_at AS seen,
    coalesce(l.url,(SELECT o.url FROM origins o WHERE o.listing_id=l.id ORDER BY o.url LIMIT 1)) AS url
    FROM matches m JOIN listings l ON l.id=m.listing_id WHERE m.profile_id=? AND m.score>=? AND l.closed_at IS NULL AND l.first_seen_at>?
    AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.profile_id=m.profile_id AND a.listing_id=l.id)
    AND ${visibleSql("m.profile_id", "l")}
    ORDER BY l.id IN (SELECT j.value FROM deliveries d, json_each(d.payload,'$.listings') j WHERE d.profile_id=m.profile_id
      AND d.kind='top' AND d.id<>? AND d.sent_at IS NOT NULL AND (d.last_error IS NULL OR d.last_error LIKE 'Combined with %')), m.score DESC, m.sort_at DESC, l.id`)
    .all(r.profile_id, topFloor(p), week, r.id) as (Listed & { id: string; opportunity: string | null; seen: string })[])
    .filter(l => wantsType(holder, l) && alertTitleAllowed(p, l.title)), postingKey).slice(0, 10);
  db.prepare("UPDATE deliveries SET payload=json_set(payload,'$.listings',json(?)) WHERE id=?").run(JSON.stringify(rows.map(l => l.id)), r.id);
  return rows.map(l => ({ id: postingKey(l), score: l.score, items: [{ label: (l.seen > day ? "New · " : "") + listingLabel(l, hasSkills), url: l.url }] }));
}

/**
 * Tries email filters on the open, unhidden listings first seen in the last week that score at least the lowest allowed
 * minimum, with the same rule the notifier uses. `examples` are the best few titles that would be emailed.
 */
export function alertPreview(db: DB, profileId: string, filters: Parameters<typeof alertAllowed>[0], now = new Date()) {
  const days = 7, since = new Date(now.getTime() - days * DAY).toISOString();
  const row = profile(db, profileId);
  const rows = (registerCompanyKey(db).prepare(`SELECT l.id,l.title,l.company,l.location,l.opportunity,m.score FROM matches m JOIN listings l ON l.id=m.listing_id
    WHERE m.profile_id=? AND m.score>=? AND l.closed_at IS NULL AND l.first_seen_at>? AND ${visibleSql("m.profile_id", "l")} ORDER BY m.score DESC, m.sort_at DESC, l.id`)
    .all(profileId, LOWEST_ALERT_SCORE, since) as { id: string; title: string; company: string; location: string | null; opportunity: string | null; score: number }[]);
  const passing = distinct(rows.filter(l => (!row || wantsType(row, l)) && alertAllowed(filters, l, l.score)), postingKey);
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

const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const percent = (value: number) => Math.round(value * 100) + "%";
const monthName = (month: string) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
  .format(Date.parse(month + "-01T00:00:00.000Z"));
/** The month a report slot covers: the one before the slot's month. */
function reportedMonth(slot: string) {
  const [year, month] = slot.split("-").map(Number) as [number, number];
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

function reportItems(db: DB, pid: string, month: string, now: string, p: Prefs): Item[] {
  const report = monthlyReport(pid, month, p.timezone, db);
  const items: Item[] = [{ label: plural(report.applications, "application") + " · " + plural(report.responses, "response")
    + (report.responseRate === null ? "" : " (" + percent(report.responseRate) + " heard back)") + " · "
    + plural(report.interviews, "interview") + " · " + plural(report.offers, "offer") }];
  if (report.medianDaysToResponse !== null) items.push({ label: "Typical wait for a response: " + report.medianDaysToResponse + (report.medianDaysToResponse === 1 ? " day" : " days") });
  const best = bestSource(report);
  if (best) items.push({ label: best.byRate
    ? "Best source: " + best.label + " · " + best.responses + " of " + best.applications + " applications heard back (" + percent(best.responses / best.applications) + ")"
    : "Most applications: " + best.label + " · " + plural(best.applications, "application") });
  if (report.topCompanies.length) items.push({ label: "Top companies: " + report.topCompanies.slice(0, 5).map(c => c.company + " (" + c.applications + ")").join(", ") });
  const until = new Date(Date.parse(now) + 7 * DAY).toISOString();
  const events = db.prepare(eventSelect + " AND e.starts_at>? AND e.starts_at<=? ORDER BY e.starts_at").all(pid, now, until) as Event[];
  items.push({ label: plural(events.length, "upcoming event") + " in the next 7 days" }, ...events.map(e => eventItem(e, p)));
  return items;
}

/** Event, follow-up and closed-posting reminders: one application each, never combined. */
function reminder(db: DB, r: Row, p: Prefs, now: string): Notice | null {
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
  return null;
}

/** `id` is the postingKey, so one posting listed twice is one entry. */
type Entry = { id: string; score: number; items: Item[] };
/** One profile's part of an email. `lead` comes first; `entries` are listings, at most `limit` shown. `primary` sections set the subject;
 * a `single` subject names one listing, so it changes when the email holds more. */
type Section = { pid: string; name: string; subject: string; primary: boolean; single?: boolean; lead: Item[]; entries: Entry[]; limit: number };

/** Whether a watch email about the listing already went to the profile, so a later instant email would repeat it. */
function watchSent(db: DB, pid: string, listingId: string) {
  return !!db.prepare(`SELECT 1 FROM deliveries WHERE profile_id=? AND kind='watch' AND json_extract(payload,'$.subject')=?
    AND sent_at IS NOT NULL AND (last_error IS NULL OR last_error LIKE 'Combined with %') LIMIT 1`).get(pid, listingId);
}

/** A delivery's content for its profile, checked against the profile's settings, filters and hidden lists now. */
function section(db: DB, r: Row, holder: ProfileRow, now: string): Section | null {
  const p = prefs(holder), data = JSON.parse(r.payload) as Payload, pid = r.profile_id, skills = skilled(holder);
  const base = { pid, name: profileName(holder), primary: false, lead: [] as Item[], entries: [] as Entry[], limit: Infinity };
  if (r.kind === "top") {
    // Only today's slot is sent, so days queued while mail was down do not arrive as a burst.
    const entries = p.dailyTopMatches && data.occurrence === digestDate(now, p.timezone, false) ? topEntries(db, r, now, holder, skills) : [];
    return entries.length ? { ...base, subject: "Your top matches today", entries } : null;
  }
  if (r.kind === "report") {
    // Only this month's report: one held back by an outage is not sent a month late.
    if (reportFrequency(p) !== "monthly" || data.occurrence !== monthSlot(now, p.timezone)) return null;
    const month = reportedMonth(data.occurrence);
    return { ...base, subject: "Your " + monthName(month) + " Shortlist report", lead: reportItems(db, pid, month, now, p) };
  }
  if (r.kind === "program" || r.kind === "deadline") {
    const program = programRow(db, data.subject);
    if (!program || !program.enabled || !wantsPrograms(holder)) return null;
    const config = programConfig(program);
    if (r.kind === "program") {
      const lines = data.lines ?? [];
      return { ...base, primary: true, subject: "Research program update: " + config.name, lead: [
        { label: config.name + " · " + config.institute + ": new text on the program page. Check it for dates and how to apply.", url: config.url },
        ...lines.map(line => ({ label: "“" + line + "”" }))] };
    }
    // Only the window still current for the deadline still set, so a changed or passed deadline sends nothing.
    if (!program.deadline || data.occurrence !== program.id + "/" + program.deadline + "/" + data.window
      || deadlineWindow(program.deadline, now, p.timezone) !== data.window) return null;
    const days = daysLeft(program.deadline, now, p.timezone);
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : "in " + days + " days";
    return { ...base, primary: true, subject: "Deadline " + when + ": " + config.name, lead: [
      { label: config.name + " · " + config.institute + ": applications close " + when + " (" + program.deadline + ").", url: config.url }] };
  }
  if (r.kind === "listing" || r.kind === "watch") {
    const l = registerCompanyKey(db).prepare(openMatch).get(pid, data.subject) as Open | undefined;
    if (!l || !wantsType(holder, l) || repost(db, pid, l, ["listing", "watch"], [], now)) return null;
    const watch = r.kind === "watch" && watchAllowed(p, l, l.score);
    // A watch email whose company is no longer watched still goes out as the instant email it replaced.
    const listed = alertAllowed(p, l, l.score) && (r.kind === "listing" ? !watchSent(db, pid, l.id) : p.frequency === "instant");
    if (!watch && !listed) return null;
    return { ...base, primary: watch, single: true, limit: alertSettings(p).maxItems, subject: watch ? "New at " + l.company + ": " + l.title : "New posting: " + l.title + " at " + l.company,
      entries: [{ id: postingKey(l), score: l.score, items: listingItem(db, l, skills) }] };
  }
  const summary = !!data.summary && reportFrequency(p) === "weekly";
  const found = emailable(db, holder, data.listings ?? [], now);
  const lead = summary ? summaryItems(db, pid, now, p) : [];
  if (!found.length && !lead.length) return null;
  return { ...base, primary: summary, subject: summary ? "Your weekly Shortlist summary" : "New postings that match you", lead,
    entries: found.map(l => ({ id: postingKey(l), score: l.score, items: listingItem(db, l, skills) })),
    limit: r.kind === "digest" ? alertSettings(p).maxItems : Infinity };
}

/**
 * One email from the sections of one or more profiles. A listing several profiles match appears once, under the
 * profile it scores highest for (the earlier profile on a tie), noting the others. With two or more profiles left
 * holding items, each part gets a heading with the profile name; a single part reads exactly as its own email would.
 */
function compose(sections: Section[]): Notice | null {
  const byProfile = new Map<string, Section>();
  for (const s of sections) {
    const merged = byProfile.get(s.pid);
    if (!merged) { byProfile.set(s.pid, { ...s }); continue; }
    // A watch and an instant email for the same listing and profile, or one posting listed twice.
    const known = new Set(merged.entries.map(e => e.id));
    byProfile.set(s.pid, { ...merged, primary: merged.primary || s.primary, subject: merged.primary || !s.primary ? merged.subject : s.subject,
      lead: [...merged.lead, ...s.lead], entries: [...merged.entries, ...s.entries.filter(e => !known.has(e.id))] });
  }
  const profiles = [...byProfile.values()];
  // Stable, so with equal scores the watched company's posting stays first.
  for (const s of profiles) if (s.single) s.entries = [...s.entries].sort((a, b) => b.score - a.score);
  const owner = new Map<string, { section: Section; score: number }>();
  for (const s of profiles) for (const e of s.entries) {
    const current = owner.get(e.id);
    if (!current || e.score > current.score) owner.set(e.id, { section: s, score: e.score });
  }
  const parts = profiles.flatMap(s => {
    const own = s.entries.filter(e => owner.get(e.id)!.section === s).map(e => {
      const others = profiles.flatMap(o => o === s ? [] : o.entries.filter(x => x.id === e.id).map(x => o.name + " " + x.score + "%"));
      return others.length ? { ...e, items: e.items.map(item => ({ ...item, label: item.label + " · also matches " + others.join(", ") })) } : e;
    });
    const shown = own.slice(0, s.limit);
    const items: Item[] = [...s.lead, ...shown.flatMap(e => e.items)];
    if (own.length > shown.length) items.push({ label: "And " + (own.length - shown.length) + " more on the Jobs page in Shortlist" });
    return items.length ? [{ name: s.name, items }] : [];
  });
  if (!parts.length) return null;
  const lead = profiles.find(s => s.primary) ?? profiles[0]!, extra = owner.size - 1;
  return { subject: !lead.single || !extra ? lead.subject : lead.primary ? lead.subject + " and " + extra + " more" : owner.size + " new postings that match you",
    items: parts.length === 1 ? parts[0]!.items : parts.flatMap(part => [{ label: part.name, heading: true }, ...part.items]) };
}

/** Kinds a combined email merges, and the payload field naming the slot they share; null merges everything pending. */
const combinable: Record<string, { kinds: string[]; slot: "occurrence" | null }> = {
  digest: { kinds: ["digest"], slot: "occurrence" }, top: { kinds: ["top"], slot: "occurrence" },
  summary: { kinds: ["summary"], slot: "occurrence" }, report: { kinds: ["report"], slot: "occurrence" },
  program: { kinds: ["program"], slot: "occurrence" }, deadline: { kinds: ["deadline"], slot: "occurrence" },
  listing: { kinds: ["listing", "watch"], slot: null }, watch: { kinds: ["listing", "watch"], slot: null },
};

/** Profiles share emails when they send to the same address on the same schedule: time zone, frequency and quiet hours. */
const groupKey = (p: Prefs) => p.email && JSON.stringify([p.email.trim().toLowerCase(), p.timezone, p.frequency, p.quietHours ? [p.quietHours.start, p.quietHours.end] : null]);

/** The profiles whose emails combine with this one's, oldest first; just the profile when combining is off. */
function members(db: DB, holder: ProfileRow) {
  const setting = db.prepare("SELECT combine_emails AS enabled FROM workspace WHERE singleton=1").get() as { enabled: number } | undefined;
  const key = groupKey(prefs(holder));
  if (setting?.enabled === 0 || !key) return [holder];
  return (db.prepare("SELECT * FROM profiles ORDER BY created_at,id").all() as ProfileRow[])
    .filter(row => row.id === holder.id || groupKey(prefs(row)) === key);
}

/**
 * The deliveries sent together with `row`, worked out at send time so profile edits since queueing count: pending rows of
 * the same slot for the profiles in its group, ordered by profile age. The first is sent; the rest are folded into it.
 * Watch and instant emails have no slot: all that are pending go out as one email, so a sync that finds ten jobs sends one.
 */
function batch(db: DB, row: Row, holder: ProfileRow, now: string) {
  const spec = combinable[row.kind];
  if (!spec) return [{ row, holder }];
  const group = members(db, holder), order = new Map(group.map((g, i) => [g.id, i]));
  const rows = db.prepare(`SELECT d.* FROM deliveries d JOIN profiles p ON p.id=d.profile_id WHERE ${pending}
    AND d.profile_id IN (SELECT value FROM json_each(?)) AND d.kind IN (SELECT value FROM json_each(?)) AND (? IS NULL OR json_extract(d.payload,'$.occurrence')=?)
    AND (d.kind<>'listing' OR json_extract(p.settings,'$.preferences.frequency')='instant')`)
    .all(now, JSON.stringify(group.map(g => g.id)), JSON.stringify(spec.kinds), spec.slot, (JSON.parse(row.payload) as Payload).occurrence) as Row[];
  if (!rows.some(r => r.id === row.id)) rows.push(row);
  return rows.sort((a, b) => order.get(a.profile_id)! - order.get(b.profile_id)! || b.kind.localeCompare(a.kind) || a.id.localeCompare(b.id))
    .map(r => ({ row: r, holder: group[order.get(r.profile_id)!]! }));
}

function notice(db: DB, rows: ReturnType<typeof batch>, now: string): Notice | null {
  const [first] = rows;
  if (!first) return null;
  if (!combinable[first.row.kind]) return reminder(db, first.row, prefs(first.holder), now);
  // A program belongs to the workspace, so profiles sharing the email would only repeat it: one copy, from the first eligible.
  if (first.row.kind === "program" || first.row.kind === "deadline") {
    const part = rows.map(({ row, holder }) => section(db, row, holder, now)).find(Boolean);
    return part ? { subject: part.subject, items: part.lead } : null;
  }
  return compose(rows.flatMap(({ row, holder }) => section(db, row, holder, now) ?? []));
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
    let rows = p.email ? batch(db, row, holder, now) : [{ row, holder }];
    if (p.email && (row.kind === "listing" || row.kind === "watch")) {
      // Only postings the email really lists count as sent, so the others never hide a later repost.
      const listed = rows.filter(r => section(db, r.row, r.holder, now)), skip = db.prepare("UPDATE deliveries SET sent_at=?,last_error='No longer eligible',claimed_by=NULL,claimed_until=NULL WHERE id=?");
      for (const r of rows) if (!listed.includes(r)) skip.run(now, r.row.id);
      if (!listed.length) return { skipped: true } as const;
      rows = listed;
    }
    const each = (sql: string, ...values: unknown[]) => { const statement = db.prepare(sql); for (const r of rows) statement.run(...values, r.row.id); };
    const content = p.email && notice(db, rows, now);
    if (!content || !p.email) {
      each("UPDATE deliveries SET sent_at=?,last_error='No longer eligible',claimed_by=NULL,claimed_until=NULL WHERE id=?", now);
      return { skipped: true } as const;
    }
    // Profiles in a group share quiet hours, so the first one's apply to all.
    const allowed = nextPermitted(Date.parse(now), p);
    if (allowed !== now) {
      each("UPDATE deliveries SET due_at=?,claimed_by=NULL,claimed_until=NULL WHERE id=?", allowed);
      return { skipped: true } as const;
    }
    each("UPDATE deliveries SET claimed_by=?,claimed_until=?,attempts=attempts+1 WHERE id=?", owner, new Date(Date.parse(now) + LEASE_MS).toISOString());
    const lead = rows[0]!;
    return { skipped: false, row: lead.row, rows: rows.map(r => r.row), recipient: prefs(lead.holder).email ?? p.email, content } as const;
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
      const sent = db.prepare("UPDATE deliveries SET sent_at=?,claimed_by=NULL,claimed_until=NULL,last_error=? WHERE id=? AND claimed_by=?");
      const at = clock().toISOString();
      db.transaction(() => { for (const r of work.rows) sent.run(at, r.id === work.row.id ? null : "Combined with " + work.row.profile_id, r.id, owner); })();
    } catch {
      const retry = new Date(clock().getTime() + Math.min(360, 2 ** Math.min(10, work.row.attempts)) * 60_000).toISOString();
      const failed = db.prepare("UPDATE deliveries SET due_at=?,claimed_by=NULL,claimed_until=NULL,last_error='Mail delivery failed' WHERE id=? AND claimed_by=?");
      db.transaction(() => { for (const r of work.rows) failed.run(retry, r.id, owner); })();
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
