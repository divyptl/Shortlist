import type { z } from "zod";
import type { Opportunity, ProfileData } from "@/contracts/types";
import { companyKey } from "../../shared/company-key";

export const typeLabels: Record<z.infer<typeof Opportunity>, string> = {
  internship: "Internship", "full-time": "Full-time", "part-time": "Part-time", "co-op": "Co-op", research: "Research", freelance: "Freelance",
};

/** The last month (0-11) each season is still worth looking for; winter runs into the next year. */
const SEASON_ENDS = { spring: 4, summer: 7, fall: 10, winter: 11 } as const;
/** Seasons that are not over yet, through two years ahead, in calendar order. A saved season stays listed after it ends. */
export function seasonOptions(now = new Date(), saved?: string) {
  const year = now.getFullYear();
  const options: Array<{ value: string; label: string }> = [];
  for (const y of [year, year + 1, year + 2]) for (const term of ["spring", "summer", "fall", "winter"] as const) {
    if (y === year && now.getMonth() > SEASON_ENDS[term] && saved !== `${term}-${y}`) continue;
    options.push({ value: `${term}-${y}`, label: `${term[0]!.toUpperCase()}${term.slice(1)} ${y}` });
  }
  return options;
}

/** One company per line, since names such as "Acme, Inc." hold commas. Repeats of the same company are dropped. */
export function companyList(value: string) {
  const seen = new Set<string>();
  return value.split(/\r?\n/).map(line => line.trim()).filter(name => {
    const key = name && companyKey(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function companyProblem(companies: string[]) {
  if (companies.length > 100) return "Watch up to 100 companies.";
  if (companies.some(name => name.length > 240)) return "Each company name can be up to 240 characters.";
  return "";
}

export const reportLabels = { monthly: "Monthly report", weekly: "Weekly summary", off: "Off" } as const;

type Prefs = ProfileData["preferences"];
const sameAddress = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export const listWords = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** Other profiles mailing the same address, and why any of them cannot share one email with this profile. */
export function addressPeers(profile: ProfileData, profiles: ProfileData[]) {
  const mine = profile.preferences;
  return profiles.filter(other => other.id !== profile.id && sameAddress(other.preferences.email, mine.email)).map(other => {
    const theirs: Prefs = other.preferences;
    const differs = [
      theirs.timezone !== mine.timezone && "time zone",
      theirs.frequency !== mine.frequency && "frequency",
      (theirs.quietHours?.start !== mine.quietHours?.start || theirs.quietHours?.end !== mine.quietHours?.end) && "quiet hours",
    ].filter((value): value is string => !!value);
    return { id: other.id, name: other.name, differs };
  });
}

