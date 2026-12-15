import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import type { ListingData, ProfileData } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import { listings, matches, workspace } from "../../db/schema";
import { experience, opportunity, opportunityBefore4, scoreListing, SCORING_VERSION, titledOpportunity } from "../../sources";
import { getProfile, listProfiles } from "./profiles";
import { unpackListing } from "./listings";

export function rebuildProfileMatches(profileId: string) {
  return getDb().transaction(() => {
    const profile = getProfile(profileId);
    const now = new Date().toISOString();
    const db = orm();
    db.delete(matches).where(and(eq(matches.profileId, profileId), sql`exists (select 1 from listings l where l.id = ${matches.listingId} and l.closed_at is not null)`)).run();
    for (const row of db.select().from(listings).where(isNull(listings.closedAt)).all()) {
      const listing = unpackListing(row);
      matchForProfile(profile, listing, now);
    }
  }).immediate();
}

export function matchForProfile(profile: ProfileData, listing: ListingData, now: string) {
  const match = scoreListing(profile, listing);
  const sortAt = listing.postedAt ?? listing.firstSeenAt;
  orm().insert(matches).values({ ...match, profileId: profile.id, listingId: listing.id, matchedAt: now, sortAt })
    .onConflictDoUpdate({ target: [matches.profileId, matches.listingId], set: { ...match, sortAt } }).run();
}

/** The substring readers before SCORING_VERSION 2, which read "International" as an internship for a student. */
function legacyOpportunity(title: string): ListingData["opportunity"] {
  const value = title.toLowerCase();
  if (/intern/.test(value)) return "internship";
  if (/co.?op|cooperative/.test(value)) return "co-op";
  if (/research|phd|postdoc/.test(value)) return "research";
  if (/freelance|contractor|self.employ/.test(value)) return "freelance";
  if (/part.?time/.test(value)) return "part-time";
  if (/full.?time|permanent|regular/.test(value)) return "full-time";
  return null;
}
function legacyExperience(title: string): ListingData["experience"] {
  const value = title.toLowerCase();
  if (/student|intern|graduate|entry|junior|early career/.test(value)) return "student";
  if (/lead|principal|director|head of/.test(value)) return "lead";
  if (/senior|staff|expert/.test(value)) return "senior";
  if (/mid.?level|intermediate/.test(value)) return "mid";
  if (/experience|professional/.test(value)) return "entry";
  return null;
}
/**
 * A stored type or level the old reader took from the title, read again from the title. Board fields are not stored, so a
 * value the old reader would also have produced from the title is assumed to have come from it; the next sync of the
 * board writes the board's own value back either way. An internship title wins over the board's type, as it does in a sync. Only synced listings are touched: a listing the user entered keeps
 * the type and level they chose.
 */
function repaired(listing: ListingData): Pick<ListingData, "opportunity" | "experience"> | null {
  const byTitle = listing.opportunity !== null && (listing.opportunity === legacyOpportunity(listing.title) || listing.opportunity === opportunityBefore4(listing.title));
  const kind = titledOpportunity(listing.title, byTitle ? opportunity(listing.title) : listing.opportunity);
  const level = listing.experience !== null && listing.experience === legacyExperience(listing.title) ? experience(listing.title) : listing.experience;
  return kind === listing.opportunity && level === listing.experience ? null : { opportunity: kind, experience: level };
}

const RESCORE_CHUNK = 500;
/**
 * Rescores every open listing for every profile once after scoring changes (SCORING_VERSION), so stored scores, alerts
 * and digests follow the new rules without waiting for each board to sync again. No email is queued: pending emails
 * re-read the score when they are sent. Work runs in short transactions so syncs and requests are never blocked for long;
 * if it stops halfway the version stays old and the next start runs it again. Returns whether it ran.
 */
export function rescoreMatches(): boolean {
  const db = orm();
  const stored = db.select({ version: workspace.scoringVersion }).from(workspace).get();
  if (!stored || stored.version === SCORING_VERSION) return false;
  const profiles = listProfiles();
  const sourced = sql<number>`exists (select 1 from origins o where o.listing_id = ${listings.id})`;
  // The same upsert as matchForProfile, prepared once: tens of thousands of rows run in seconds, not tens of seconds.
  const upsert = getDb().prepare(`INSERT INTO matches (profile_id, listing_id, score, reasons, fit, matched_at, sort_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (profile_id, listing_id) DO UPDATE SET score = excluded.score, reasons = excluded.reasons, fit = excluded.fit, sort_at = excluded.sort_at`);
  for (let after = ""; ;) {
    const rows = db.select({ row: listings, sourced }).from(listings).where(and(isNull(listings.closedAt), gt(listings.id, after)))
      .orderBy(asc(listings.id)).limit(RESCORE_CHUNK).all();
    if (!rows.length) break;
    getDb().transaction(() => {
      for (const { row, sourced } of rows) {
        let listing = unpackListing(row);
        const fix = sourced ? repaired(listing) : null;
        if (fix) { db.update(listings).set(fix).where(eq(listings.id, listing.id)).run(); listing = { ...listing, ...fix }; }
        // A missing match dates from the listing, so a rescore never makes an old posting look newly matched.
        for (const profile of profiles) {
          const { score, reasons, fit } = scoreListing(profile, listing);
          upsert.run(profile.id, listing.id, score, JSON.stringify(reasons), JSON.stringify(fit), listing.firstSeenAt, listing.postedAt ?? listing.firstSeenAt);
        }
      }
    }).immediate();
    after = rows[rows.length - 1]!.row.id;
  }
  db.update(workspace).set({ scoringVersion: SCORING_VERSION }).where(eq(workspace.singleton, 1)).run();
  return true;
}
