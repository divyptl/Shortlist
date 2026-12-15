import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, gte, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { Id, Instant, ListingInput, type ListingData, type ListingFilters } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import { applications, listings, matches, origins, sources } from "../../db/schema";
import { companyKey } from "../../shared/company-key";
import { countryOptions, locationCountry } from "../../shared/countries";
import { canonicalKey } from "../../sources";
import { extractRequirements } from "../../sources/skill-taxonomy";
import { DataError, required } from "./errors";
import { visibleCondition } from "./visibility";
import { matchForProfile } from "./matching";
import { getProfile, listProfiles } from "./profiles";

export function unpackListing({ canonicalKey: _key, ...listing }: typeof listings.$inferSelect): ListingData {
  void _key;
  return listing;
}

export const getListing = (id: string) => unpackListing(required(orm().select().from(listings).where(eq(listings.id, id)).get(), "Listing"));

export function createListing(raw: z.input<typeof ListingInput>) {
  const input = ListingInput.parse(raw);
  if (!input.requirements.length) input.requirements = extractRequirements(`${input.title} ${input.description}`);
  input.country ??= locationCountry(input.location);
  const now = new Date().toISOString();
  const id = randomUUID();
  const key = input.url ? canonicalKey(input) : "manual:" + id;
  return getDb().transaction(() => {
    const created = orm().insert(listings).values({ ...input, id, canonicalKey: key, firstSeenAt: now, lastSeenAt: now })
      .onConflictDoNothing().returning().get();
    if (!created) return unpackListing(required(orm().select().from(listings).where(eq(listings.canonicalKey, key)).get(), "Listing"));
    const listing = unpackListing(created);
    for (const profile of listProfiles()) matchForProfile(profile, listing, now);
    return listing;
  }).immediate();
}

export function lookupListing(profileId: string, url: string) {
  getProfile(profileId);
  const keyForUrl = (link: string) => canonicalKey({ url: link, company: "", title: "", description: "", location: null, remote: null,
    opportunity: null, experience: null, pay: null, postedAt: null });
  const key = keyForUrl(url);
  const found = orm().select().from(listings).where(eq(listings.canonicalKey, key)).get();
  if (found) return unpackListing(found);
  const rows = getDb().prepare<[], { url: string; listing_id: string }>("SELECT url, listing_id FROM origins");
  for (const origin of rows.iterate()) {
    if (keyForUrl(origin.url) === key) return getListing(origin.listing_id);
  }
  return null;
}

const Cursor = z.tuple([z.int().min(0).max(100), Instant, Id]);

type Filters = z.infer<typeof ListingFilters> & { fullyMeetsRequirements?: boolean };

/** SQL conditions for discovery filters, shared by the page query and the total count. */
function filterConditions(profileId: string, filters: Filters) {
  const conditions: Array<SQL | undefined> = [eq(matches.profileId, profileId), isNull(listings.closedAt), visibleCondition(profileId, listings.id, listings.company)];
  const q = filters.q?.trim().toLocaleLowerCase();
  if (q) {
    const like = "%" + q.replace(/[\\%_]/g, char => "\\" + char) + "%";
    conditions.push(sql`(lower(${listings.title}) like ${like} escape '\\' or lower(${listings.company}) like ${like} escape '\\' or lower(coalesce(${listings.location}, '')) like ${like} escape '\\')`);
  }
  if (filters.type === "internship") conditions.push(sql`(${listings.opportunity} = 'internship' or lower(${listings.title}) like '%intern%')`);
  else if (filters.type) conditions.push(eq(listings.opportunity, filters.type));
  if (filters.season === "profile") {
    // Internships often leave the year out ("12-week summer program"); hiding them would lose open jobs, so they stay in.
    conditions.push(sql`exists (select 1 from json_each(${matches.reasons}) where value like 'season: matched%'
      or (value like 'season: %not stated%' and (${listings.opportunity} in ('internship', 'co-op') or ${listings.id} in (select listing_id from origins where external_id like 'program:%'))))`);
  }
  if (filters.remote === "remote") conditions.push(eq(listings.remote, true));
  if (filters.remote === "onsite") conditions.push(sql`coalesce(${listings.remote}, 0) = 0`);
  if (filters.country) {
    // Postings whose location lists several places often have no single country; match the country name in the text too.
    const name = countryOptions.find(option => option.code === filters.country)?.name.toLocaleLowerCase();
    conditions.push(name ? sql`(${listings.country} = ${filters.country} or (${listings.country} is null and lower(coalesce(${listings.location}, '')) like ${"%" + name + "%"}))`
      : eq(listings.country, filters.country));
  }
  if (filters.postedWithinDays) conditions.push(gte(matches.sortAt, new Date(Date.now() - filters.postedWithinDays * 86_400_000).toISOString()));
  if (filters.minScore) conditions.push(gte(matches.score, filters.minScore));
  if (filters.skills === "all" || filters.fullyMeetsRequirements) {
    conditions.push(sql`json_extract(${matches.fit}, '$.total') > 0 and json_array_length(${matches.fit}, '$.missing') = 0`);
  } else if (filters.skills === "most") {
    conditions.push(sql`json_extract(${matches.fit}, '$.total') > 0 and json_array_length(${matches.fit}, '$.met') * 2 >= json_extract(${matches.fit}, '$.total')`);
  }
  if (filters.firstSeenAfter) conditions.push(gt(listings.firstSeenAt, filters.firstSeenAfter));
  if (filters.hideTracked) conditions.push(sql`not exists (select 1 from ${applications} a where a.profile_id = ${profileId} and a.listing_id = ${listings.id})`);
  return conditions;
}

export function listMatches(profileId: string, cursor: string | null, limit: number, filters: Filters | boolean = {}) {
  getProfile(profileId);
  const options: Filters = typeof filters === "boolean" ? { fullyMeetsRequirements: filters } : filters;
  let after;
  if (cursor) {
    try {
      const [score, at, id] = Cursor.parse(JSON.parse(Buffer.from(cursor, "base64url").toString()));
      after = or(lt(matches.score, score), and(eq(matches.score, score), lt(matches.sortAt, at)),
        and(eq(matches.score, score), eq(matches.sortAt, at), lt(matches.listingId, id)));
    } catch { throw new DataError("invalid_input", "Invalid listing cursor."); }
  }
  const conditions = filterConditions(profileId, options);
  const total = orm().select({ count: sql<number>`count(*)` }).from(matches).innerJoin(listings, eq(listings.id, matches.listingId))
    .where(and(...conditions)).get()?.count ?? 0;
  const rows = orm().select().from(matches).innerJoin(listings, eq(listings.id, matches.listingId))
    .where(and(...conditions, after)).orderBy(desc(matches.score), desc(matches.sortAt), desc(matches.listingId))
    .limit(limit + 1).all();
  const people = getDb().prepare<[string], { count: number }>("SELECT count(*) AS count FROM contacts WHERE company_key=?");
  const data = rows.slice(0, limit).map(({ listings: row, matches: { score, reasons, fit, matchedAt, sortAt } }) => {
    const attribution = orm().select({ origin: origins, config: sources.config }).from(origins)
      .innerJoin(sources, eq(origins.sourceId, sources.id)).where(eq(origins.listingId, row.id))
      .orderBy(origins.sourceId, origins.externalId).all();
    return { listing: unpackListing(row), match: { score, reasons, fit, matchedAt, sortAt },
      origins: attribution.map(({ origin, config }) => ({ ...origin, provider: config.provider })),
      contactCount: people.get(companyKey(row.company))?.count ?? 0 };
  });
  const last = data.at(-1);
  const nextCursor = last && rows.length > limit ? Buffer.from(JSON.stringify([last.match.score, last.match.sortAt, last.listing.id])).toString("base64url") : null;
  return { data, nextCursor, total };
}

/** Countries of the profile's open matches with how many jobs each has under the other filters, most first. */
export function listingCountries(profileId: string, filters: Filters = {}) {
  getProfile(profileId);
  return orm().select({ code: listings.country, count: sql<number>`count(*)` }).from(matches).innerJoin(listings, eq(listings.id, matches.listingId))
    .where(and(...filterConditions(profileId, { ...filters, country: undefined }), sql`${listings.country} is not null`))
    .groupBy(listings.country).orderBy(desc(sql`count(*)`)).all()
    .map(row => ({ code: row.code!, name: countryOptions.find(option => option.code === row.code)?.name ?? row.code!, count: row.count }));
}
