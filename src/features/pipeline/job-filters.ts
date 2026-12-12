import { z } from "zod";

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
});
export type JobFilterValues = z.infer<typeof JobFilters>;
export const emptyJobFilters: JobFilterValues = { q: "", type: "", season: "", remote: "", country: "", posted: "", minScore: "", skills: "", hideTracked: false };

export function activeFilterCount(filters: JobFilterValues) {
  return Object.entries(filters).filter(([key, value]) => key !== "q" && value !== "" && value !== false).length + (filters.q.trim() ? 1 : 0);
}

/** Query string for GET /api/listings. The season filter applies only when the profile has a target season. */
export function filterQuery(filters: JobFilterValues, profileId: string, hasSeason: boolean) {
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
export function plainReason(reason: string): string | null {
  const [name = "", rest = ""] = reason.split(/:\s(.*)/s);
  const label: Record<string, string> = {
    role: "Role", "opportunity type": "Job type", keywords: "Keywords", "location or remote": "Location", experience: "Experience level",
    company: "Company", pay: "Pay", country: "Country", season: "Season", "resume skills": "Skills",
  };
  const title = label[name] ?? name;
  if (name === "country" && rest.endsWith(" matched")) return `✓ Country — ${rest.slice(0, -8)}`;
  if (rest.startsWith("matched")) return `✓ ${title}${rest.length > 7 ? " — " + rest.slice(8) : " matches"}`;
  if (rest.startsWith("no match")) return `✗ ${title} doesn’t match`;
  if (rest.includes("unknown") || rest.includes("not stated")) return `? ${title} not stated in the posting`;
  return `${title}: ${rest.replace("; score capped at 49", "")}`;
}
