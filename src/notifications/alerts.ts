import type { ProfileData } from "../contracts/types";
import { isWatched } from "../shared/watch-list";
import { titleMatches, titleWords } from "../shared/titles";

type AlertPrefs = Partial<Pick<ProfileData["preferences"], "alertTitles" | "alertExclude" | "alertMinScore" | "alertMaxItems">>;
/** Before these fields existed. Stored settings are read without parsing, so older profiles fall back to them. */
export const ALERT_DEFAULTS = { titles: [] as string[], exclude: [] as string[], minScore: 70, maxItems: 25 };
/** Daily top matches list matches from 50%; a minimum raised above the default raises that floor too. */
export const TOP_FLOOR = 50;

export function alertSettings(p: AlertPrefs) {
  return { titles: p.alertTitles ?? ALERT_DEFAULTS.titles, exclude: p.alertExclude ?? ALERT_DEFAULTS.exclude,
    minScore: p.alertMinScore ?? ALERT_DEFAULTS.minScore, maxItems: p.alertMaxItems ?? ALERT_DEFAULTS.maxItems };
}

/** Whole words in any case, allowing a plural "s": "Senior" blocks "Senior Engineer" and "Seniors", never "Seniority". */
function excluded(exclude: readonly string[], title: string) {
  const words = titleWords(title);
  return exclude.some(value => {
    const phrase = titleWords(value);
    return phrase.length > 2 && (words.includes(phrase) || words.includes(phrase.slice(0, -1) + "s "));
  });
}

/** Whether a title passes the title filters alone: not excluded, and naming a wanted role when any are set. */
export function alertTitleAllowed(p: AlertPrefs, title: string) {
  const { titles, exclude } = alertSettings(p);
  return !excluded(exclude, title) && (!titles.length || titleMatches(titles, title));
}

/** The one rule every job email (instant, digest) uses, at queue time and again at send time. */
export function alertAllowed(p: AlertPrefs, listing: { title: string }, score: number) {
  return score >= alertSettings(p).minScore && alertTitleAllowed(p, listing.title);
}

/** The daily top matches floor: 50%, or the email minimum when it was raised above the default 70%. */
export function topFloor(p: AlertPrefs) {
  const { minScore } = alertSettings(p);
  return minScore > ALERT_DEFAULTS.minScore ? minScore : TOP_FLOOR;
}
/** The lowest email minimum allowed, so a sync can skip lower scores without reading each profile. */
export const LOWEST_ALERT_SCORE = 50;

/** Watched companies email from this score, the same floor as the daily top matches. */
export const WATCH_MIN_SCORE = 50;
/** Whether the company is one the profile watches: the same company, or one name extending the other ("Google", "Google Cloud"). */
export const watchedCompany = (p: { watchCompanies?: readonly string[] }, company: string) => isWatched(company, p.watchCompanies ?? []);
/** A posting at a watched company is emailed at once from 50%, when it passes the title filters. */
export function watchAllowed(p: AlertPrefs & { watchCompanies?: readonly string[] }, listing: { title: string; company: string }, score: number) {
  return score >= WATCH_MIN_SCORE && watchedCompany(p, listing.company) && alertTitleAllowed(p, listing.title);
}
