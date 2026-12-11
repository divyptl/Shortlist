import { and, eq, isNull, sql } from "drizzle-orm";
import type { ListingData, ProfileData } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import { listings, matches } from "../../db/schema";
import { scoreListing } from "../../sources";
import { getProfile } from "./profiles";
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
