import { and, desc, eq } from "drizzle-orm";
import type { z } from "zod";
import type { HiddenCompany } from "../../contracts/types";
import { orm } from "../../db/client";
import { hiddenCompanies, hiddenListings } from "../../db/schema";
import { companyKey } from "../../shared/company-key";
import { getListing } from "./listings";
import { getProfile } from "./profiles";

export { isHidden, registerCompanyKey, visibleCondition, visibleSql } from "./visibility";

export function hideListing(profileId: string, listingId: string, now = new Date().toISOString()) {
  getProfile(profileId);
  getListing(listingId);
  orm().insert(hiddenListings).values({ profileId, listingId, hiddenAt: now }).onConflictDoNothing().run();
}

/** Shows a hidden listing again. Showing one that is not hidden does nothing. */
export function unhideListing(profileId: string, listingId: string) {
  getProfile(profileId);
  orm().delete(hiddenListings).where(and(eq(hiddenListings.profileId, profileId), eq(hiddenListings.listingId, listingId))).run();
}

const toHidden = ({ company, companyKey: key, hiddenAt }: typeof hiddenCompanies.$inferSelect): z.infer<typeof HiddenCompany> =>
  ({ company, companyKey: key, hiddenAt });

/** Hides every listing from a company. Hiding it again under another spelling keeps the first name and time. */
export function hideCompany(profileId: string, company: string, now = new Date().toISOString()) {
  getProfile(profileId);
  const name = company.trim();
  const key = companyKey(name);
  orm().insert(hiddenCompanies).values({ profileId, companyKey: key, company: name, hiddenAt: now }).onConflictDoNothing().run();
  return toHidden(orm().select().from(hiddenCompanies).where(and(eq(hiddenCompanies.profileId, profileId), eq(hiddenCompanies.companyKey, key))).get()!);
}

/** Shows a company again, by companyKey. */
export function unhideCompany(profileId: string, key: string) {
  getProfile(profileId);
  orm().delete(hiddenCompanies).where(and(eq(hiddenCompanies.profileId, profileId), eq(hiddenCompanies.companyKey, key))).run();
}

export function listHiddenCompanies(profileId: string) {
  getProfile(profileId);
  return orm().select().from(hiddenCompanies).where(eq(hiddenCompanies.profileId, profileId))
    .orderBy(desc(hiddenCompanies.hiddenAt), hiddenCompanies.companyKey).all().map(toHidden);
}
