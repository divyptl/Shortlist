import { Today } from "../../contracts/types";
import { getDb } from "../../db/client";
import { getApplication } from "./applications";
import { registerCompanyKey, visibleSql } from "./visibility";
import { weekProgress } from "./metrics";
import { getProfile, listProfiles } from "./profiles";

const DAY = 86_400_000;
const OPEN = "('Saved','Applied','Online Assessment','Interviewing','Offer')";
const WAITING = "('Applied','Online Assessment','Interviewing')";
const LIMIT = 25;

type AppRow = { applicationId: string; title: string; company: string; stage: string; version: number; url: string | null };

/** What needs attention for one profile: the next 7 days of events, overdue follow-ups, closed postings and new strong matches. */
export function todayFor(profileId: string, now = new Date().toISOString()) {
  const profile = getProfile(profileId);
  const db = registerCompanyKey(getDb());
  const ms = Date.parse(now);
  const week = new Date(ms + 7 * DAY).toISOString();
  const app = "a.id AS applicationId, l.title, l.company, a.stage, a.version, l.url";

  const events = db.prepare(`SELECT ${app}, e.id AS eventId, e.kind, e.title AS eventTitle, e.starts_at AS startsAt
    FROM events e JOIN applications a ON a.id=e.application_id JOIN listings l ON l.id=a.listing_id
    WHERE a.profile_id=? AND a.stage IN ${OPEN} AND e.starts_at>=? AND e.starts_at<?
    AND NOT (e.kind='deadline' AND a.stage<>'Saved')
    ORDER BY e.starts_at, e.id LIMIT ${LIMIT}`).all(profileId, now, week);

  // Waiting on the employer, quiet since the last stage change or follow-up, with no interview or assessment already booked.
  const cutoff = new Date(ms - profile.preferences.followUpDays * DAY).toISOString();
  const followUps = (db.prepare(`SELECT ${app}, max(a.moved_at, coalesce(a.followed_up_at, '')) AS since
    FROM applications a JOIN listings l ON l.id=a.listing_id
    WHERE a.profile_id=? AND a.stage IN ${WAITING} AND max(a.moved_at, coalesce(a.followed_up_at, ''))<=?
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.application_id=a.id AND e.kind IN ('interview','assessment') AND e.starts_at>=?)
    ORDER BY since, a.id LIMIT ${LIMIT}`).all(profileId, cutoff, now) as Array<AppRow & { since: string }>)
    .map(row => ({ ...row, days: Math.floor((ms - Date.parse(row.since)) / DAY) }));

  const closed = db.prepare(`SELECT ${app}, l.closed_at AS closedAt FROM applications a JOIN listings l ON l.id=a.listing_id
    WHERE a.profile_id=? AND a.stage='Saved' AND l.closed_at IS NOT NULL ORDER BY l.closed_at DESC, a.id LIMIT ${LIMIT}`).all(profileId);

  const matches = db.prepare(`SELECT l.id AS listingId, l.title, l.company, l.location, l.url, m.score, m.matched_at AS matchedAt
    FROM matches m JOIN listings l ON l.id=m.listing_id
    WHERE m.profile_id=? AND m.score>=70 AND l.closed_at IS NULL AND m.matched_at>=?
    AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.profile_id=m.profile_id AND a.listing_id=l.id)
    AND ${visibleSql("m.profile_id", "l")}
    ORDER BY m.score DESC, m.matched_at DESC, l.id LIMIT 10`).all(profileId, new Date(ms - 7 * DAY).toISOString());

  // The same listing saved under another profile is a duplicate worth knowing about before saving it here.
  const trackedIn = db.prepare(`SELECT json_extract(p.settings,'$.name') AS name FROM applications a JOIN profiles p ON p.id=a.profile_id
    WHERE a.listing_id=? AND a.profile_id<>? ORDER BY p.created_at`);
  for (const match of matches as Array<{ listingId: string; trackedIn?: string[] }>) {
    match.trackedIn = (trackedIn.all(match.listingId, profileId) as Array<{ name: string }>).map(row => row.name);
  }
  return Today.parse({ events, followUps, closed, matches, goal: { target: profile.preferences.weeklyGoal, done: weekProgress(profileId, now) } });
}

/** Records that you followed up today. The stage and version stay the same, so open edits are not interrupted. */
export function markFollowedUp(id: string, now = new Date().toISOString()) {
  getApplication(id);
  getDb().prepare("UPDATE applications SET followed_up_at=? WHERE id=?").run(now, id);
  return getApplication(id);
}

/** Lowercases and strips punctuation so "Acme, Inc." matches "acme inc". */
export const normalized = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/\b(inc|llc|ltd|pvt|limited|gmbh|corp)\b\.?/g, " ").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();

/** Tracked applications in any profile with the same company and role. */
export function findDuplicates(company: string, title: string, excludeApplicationId?: string, activeProfileId?: string) {
  const wantCompany = normalized(company), wantTitle = normalized(title);
  if (!wantCompany || !wantTitle || wantCompany === "company not listed") return [];
  const names = new Map(listProfiles().map(profile => [profile.id, profile.name]));
  const rows = getDb().prepare(`SELECT a.id AS applicationId, a.profile_id AS profileId, a.stage, l.title, l.company
    FROM applications a JOIN listings l ON l.id=a.listing_id ORDER BY a.created_at, a.id`)
    .all() as Array<{ applicationId: string; profileId: string; stage: string; title: string; company: string }>;
  return rows.filter(row => row.applicationId !== excludeApplicationId && normalized(row.company) === wantCompany && normalized(row.title) === wantTitle)
    .slice(0, 20).map(row => ({ ...row, profileName: names.get(row.profileId) ?? "Another profile", sameProfile: row.profileId === activeProfileId }));
}
