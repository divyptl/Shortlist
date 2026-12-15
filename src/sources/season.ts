import type { Season } from "../contracts/types";

type SeasonData = typeof Season._output;
const terms = ["spring", "summer", "fall", "winter"] as const;
const termWords: Record<(typeof terms)[number], RegExp> = {
  spring: /\bspring\b/, summer: /\bsummer\b/, fall: /\b(fall|autumn)\b/, winter: /\bwinter\b/,
};

export const seasonLabel = (season: SeasonData) => `${season.term[0]!.toUpperCase()}${season.term.slice(1)} ${season.year}`;

/**
 * Whether a posting is for the target season. True when the title or description names the target year
 * together with the target term (or names the year in the title with no other term). False when the title
 * names only other years or only other terms of the target year. Null when the posting does not say.
 * A `yearly` page stands for a program that runs every year, so last cycle's dates on it rule nothing out.
 */
export function seasonMatch(season: SeasonData, title: string, description: string, yearly = false): boolean | null {
  const head = title.toLocaleLowerCase();
  const body = description.slice(0, 4000).toLocaleLowerCase();
  const year = String(season.year);
  const want = termWords[season.term];
  const others = terms.filter(term => term !== season.term).map(term => termWords[term]);
  const titleYears = [...head.matchAll(/\b(20\d\d)\b/g)].map(match => match[1]);
  const yearWord = new RegExp(`\\b${year}\\b`);
  if (yearWord.test(head)) {
    if (want.test(head)) return true;
    if (others.some(other => other.test(head))) return false;
    return true;
  }
  if (titleYears.length) return false;
  if (want.test(head)) {
    if (yearWord.test(body)) return true;
    if (yearly) return yearWord.test(description) ? true : null;
    const bodyYears = new Set([...body.matchAll(/\b(20\d\d)\b/g)].map(match => match[1]));
    return bodyYears.size && [...bodyYears].every(value => Number(value) < season.year) ? false : null;
  }
  if (others.some(other => other.test(head))) return false;
  const near = new RegExp(`\\b${season.term === "fall" ? "(fall|autumn)" : season.term}\\b[^.\\n]{0,20}\\b${year}\\b|\\b${year}\\b[^.\\n]{0,20}\\b${season.term === "fall" ? "(fall|autumn)" : season.term}\\b`);
  return near.test(body) ? true : null;
}
