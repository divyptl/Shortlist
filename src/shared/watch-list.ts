import { companiesMatch, companyKey } from "./company-key";

export const WATCH_LIMIT = 100;

/** Whether a company is one the profile watches: the same company, or one name extending the other ("Google", "Google Cloud"). */
export function isWatched(company: string, watchCompanies: readonly string[]) {
  const key = companyKey(company);
  return watchCompanies.some(name => companiesMatch(key, companyKey(name)) !== "none");
}

/**
 * The watch list after watching or unwatching a company. Unwatching removes every entry that makes the company count as
 * watched, so it is no longer watched afterwards. Watching an already watched company changes nothing. Null when the list is full.
 */
export function setWatched(watchCompanies: readonly string[], company: string, watch: boolean): string[] | null {
  const name = company.trim();
  if (!watch) {
    const key = companyKey(name);
    return watchCompanies.filter(entry => companiesMatch(key, companyKey(entry)) === "none");
  }
  if (isWatched(name, watchCompanies)) return [...watchCompanies];
  return watchCompanies.length >= WATCH_LIMIT ? null : [...watchCompanies, name];
}

/** Watches the company if it is not watched, otherwise unwatches it. */
export const toggleWatch = (watchCompanies: readonly string[], company: string) => setWatched(watchCompanies, company, !isWatched(company, watchCompanies));
