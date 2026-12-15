import { z } from "zod";
import type { ApplyResult, ProfileData } from "../../contracts/types";

/** Discovery filters as kept in browser storage. Empty strings mean "any". */
export const JobFilters = z.object({
  q: z.string().max(240),
  type: z.enum(["", "internship", "full-time", "part-time", "co-op", "research", "freelance"]),
  season: z.enum(["", "profile"]),
  remote: z.enum(["", "remote", "onsite"]),
  country: z.string().regex(/^([A-Z]{2})?$/).default(""),
  posted: z.enum(["", "1", "7", "30"]),
  minScore: z.enum(["", "70", "85"]),
  skills: z.enum(["", "most", "all"]),
  hideTracked: z.boolean(),
  /** Applied in the browser to the loaded jobs: the server has no company filter. */
  watchedOnly: z.boolean().default(false),
});
export type JobFilterValues = z.infer<typeof JobFilters>;
export const emptyJobFilters: JobFilterValues = { q: "", type: "", season: "", remote: "", country: "", posted: "", minScore: "", skills: "", hideTracked: false, watchedOnly: false };

export function activeFilterCount(filters: JobFilterValues) {
  return Object.entries(filters).filter(([key, value]) => key !== "q" && value !== "" && value !== false).length + (filters.q.trim() ? 1 : 0);
}

/**
 * Query string for GET /api/listings. The season filter applies only when the profile has a target season.
 * firstSeenAfter narrows to new listings; the page also filters loaded rows itself, so it is safe if the server ignores it.
 */
export function filterQuery(filters: JobFilterValues, profileId: string, hasSeason: boolean, firstSeenAfter?: string | null) {
  const params = new URLSearchParams({ profileId, limit: "50" });
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.type) params.set("type", filters.type);
  if (filters.season && hasSeason) params.set("season", filters.season);
  if (filters.remote) params.set("remote", filters.remote);
  if (filters.country) params.set("country", filters.country);
  if (filters.posted) params.set("postedWithinDays", filters.posted);
  if (filters.minScore) params.set("minScore", filters.minScore);
  if (filters.skills) params.set("skills", filters.skills);
  if (filters.hideTracked) params.set("hideTracked", "true");
  if (firstSeenAfter) params.set("firstSeenAfter", firstSeenAfter);
  return params;
}

export const matchLabel = (score: number) => `${score}% match`;

export function postedLabel(value: string, now = Date.now()) {
  const days = Math.max(0, Math.floor((now - Date.parse(value)) / 86_400_000));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months < 12 ? `${months} ${months === 1 ? "month" : "months"} ago` : "Over a year ago";
}

/** Turns a scoring reason into a short sentence, or null when it adds nothing for the reader. */
/**
 * Whether the match was scored without any profile or resume skills (scoreListing's "resume skills: add skills…" reason),
 * so "0 of N skills" would read as a mismatch rather than as nothing to compare.
 */
export const skillsUnset = (reasons: readonly string[]) => reasons.some(reason => reason.startsWith("resume skills: add skills"));
/** "Add skills to compare (N listed)" when no skills are set, otherwise "M of N skills". */
export const skillsLabel = (match: { reasons: readonly string[]; fit: { met: readonly string[]; total: number } }) =>
  skillsUnset(match.reasons) ? `Add skills to compare (${match.fit.total} listed)` : `${match.fit.met.length} of ${match.fit.total} skills`;

export function plainReason(reason: string): string | null {
  const [name = "", rest = ""] = reason.split(/:\s(.*)/s);
  const label: Record<string, string> = {
    role: "Role", "opportunity type": "Job type", keywords: "Keywords", "location or remote": "Location", experience: "Experience level",
    company: "Company", pay: "Pay", country: "Country", season: "Season", "resume skills": "Skills",
    graduation: "Graduation year", degree: "Degree", "years of experience": "Experience required", "work authorization": "Work permit",
  };
  const title = label[name] ?? name;
  if (name === "country" && rest.endsWith(" matched")) return `✓ Country — ${rest.slice(0, -8)}`;
  if (rest.startsWith("matched")) return `✓ ${title}${rest.length > 7 ? " — " + rest.slice(8) : " matches"}`;
  if (rest.startsWith("no match")) return `✗ ${title} doesn’t match`;
  if (rest.includes("unknown") || rest.includes("not stated")) return `? ${title} not stated in the posting`;
  return `${title}: ${rest.replace(/; score capped at (?:49|45)$/, "")}`;
}

/** What the Jobs page remembers per profile about visits, for the "new since your last visit" markers. */
const VisitTime = z.iso.datetime({ precision: 3 });
export const JobsVisit = z.object({ visitStart: VisitTime, baseline: VisitTime.nullable(), lastActive: VisitTime });
export type JobsVisitValue = z.infer<typeof JobsVisit>;
export const VISIT_GAP_MS = 30 * 60_000;

/**
 * Works out this visit from the stored record. A visit is everything until the page has been left for VISIT_GAP_MS, so a
 * reload or a quick trip to another page keeps the same baseline and the markers stay put. A new visit compares against
 * the time the previous visit loaded, which can over-mark a listing that arrived mid-visit but never hides one unseen.
 * No record means a first visit: nothing is marked.
 */
export function startVisit(stored: unknown, now: Date): JobsVisitValue {
  const at = now.toISOString();
  const previous = JobsVisit.safeParse(stored);
  if (!previous.success) return { visitStart: at, baseline: null, lastActive: at };
  const { visitStart, baseline, lastActive } = previous.data;
  if (now.getTime() - Date.parse(lastActive) < VISIT_GAP_MS) return { visitStart, baseline, lastActive: at };
  return { visitStart: at, baseline: visitStart, lastActive: at };
}

export const isNewListing = (firstSeenAt: string, baseline: string | null) => baseline !== null && Date.parse(firstSeenAt) > Date.parse(baseline);
export const newSinceLabel = (count: number) => `${count.toLocaleString()} new since your last visit`;

export { isWatched, setWatched, toggleWatch, WATCH_LIMIT } from "../../shared/watch-list";

/** Skills a resume check compares against: the profile's own and the resume's, once each regardless of case. */
export function profileSkills(profile: Pick<ProfileData, "skills" | "resume">) {
  const seen = new Set<string>();
  return [...profile.skills, ...profile.resume?.skills ?? []].filter(skill => {
    const key = skill.trim().toLocaleLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const peopleLabel = (count: number) => `${count.toLocaleString()} ${count === 1 ? "person" : "people"} you know`;

type Apply = z.infer<typeof ApplyResult>;
/** What the Jobs page says after Apply, and whether Undo can put things back. */
export function applyOutcome(result: Apply, company: string): { message: string; undo: "delete" | "move" | null } {
  if (result.created) return { message: `Marked Applied at ${company}.`, undo: "delete" };
  if (result.previousStage === "Saved") return { message: `Marked Applied at ${company}.`, undo: "move" };
  return { message: `Your application at ${company} is already at ${result.application.stage}.`, undo: null };
}
