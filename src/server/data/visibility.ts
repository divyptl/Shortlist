import type Database from "better-sqlite3";
import { sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { getDb } from "../../db/client";
import { hiddenCompanies, hiddenListings } from "../../db/schema";
import { companyKey } from "../../shared/company-key";

/*
 * The one definition of a hidden listing: hidden by itself for the profile, or its companyKey(company) is hidden for the
 * profile. Jobs, its counts, Today and every listing email use these helpers, so they always agree.
 */

const registered = new WeakSet<Database.Database>();
const keys = new Map<string, string>();

/** Registers company_key(name) on the connection so SQL compares companies exactly as shared/company-key does. Idempotent. */
export function registerCompanyKey(db: Database.Database = getDb()) {
  if (registered.has(db)) return db;
  db.function("company_key", { deterministic: true }, (name: unknown) => {
    if (typeof name !== "string") return null;
    let key = keys.get(name);
    if (key === undefined) {
      if (keys.size >= 50_000) keys.clear();
      keys.set(name, key = companyKey(name));
    }
    return key;
  });
  registered.add(db);
  return db;
}

/**
 * Raw SQL condition that is true when a listing is not hidden for a profile, for hand-written queries.
 * profile and listing are SQL expressions such as "m.profile_id" and "l" (the listings alias); call registerCompanyKey(db) before preparing.
 */
export const visibleSql = (profile: string, listing: string) =>
  `NOT EXISTS (SELECT 1 FROM hidden_listings hl WHERE hl.profile_id=${profile} AND hl.listing_id=${listing}.id)`
  + ` AND NOT EXISTS (SELECT 1 FROM hidden_companies hc WHERE hc.profile_id=${profile} AND hc.company_key=company_key(${listing}.company))`;

/** The drizzle form of visibleSql for one profile. Registers company_key on the current connection. */
export function visibleCondition(profileId: string, listingId: SQLiteColumn, company: SQLiteColumn): SQL {
  registerCompanyKey();
  return sql`not exists (select 1 from ${hiddenListings} hl where hl.profile_id = ${profileId} and hl.listing_id = ${listingId})
    and not exists (select 1 from ${hiddenCompanies} hc where hc.profile_id = ${profileId} and hc.company_key = company_key(${company}))`;
}

/** Whether a listing is hidden for a profile, by itself or through its company. */
export function isHidden(profileId: string, listingId: string, company: string, db: Database.Database = getDb()) {
  return !!db.prepare(`SELECT 1 FROM hidden_listings WHERE profile_id=? AND listing_id=?
    UNION ALL SELECT 1 FROM hidden_companies WHERE profile_id=? AND company_key=? LIMIT 1`).get(profileId, listingId, profileId, companyKey(company));
}
