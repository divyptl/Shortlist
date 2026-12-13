import { Stage } from "../../contracts/types";
import { getDb } from "../../db/client";
import { getProfile } from "./profiles";

type StageName = typeof Stage.options[number];
const respondedStages = new Set<StageName>(["Online Assessment", "Interviewing", "Offer", "Accepted", "Rejected"]);
const day = 86_400_000;

function monday(at: string, format: Intl.DateTimeFormat) {
  const parts = format.formatToParts(new Date(at));
  const get = (part: string) => Number(parts.find(p => p.type === part)?.value);
  const date = new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
  return date.getTime() - ((date.getUTCDay() + 6) % 7) * day;
}

export function dashboard(profileId: string, now = new Date().toISOString()) {
  const profile = getProfile(profileId);
  const format = new Intl.DateTimeFormat("en-US", { timeZone: profile.preferences.timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const current = monday(now, format);
  const weeks = Array.from({ length: 12 }, (_, i) => ({
    weekStart: new Date(current - (11 - i) * 7 * day).toISOString().slice(0, 10), applications: 0,
  }));
  const milestones = new Map(Stage.options.map(stage => [stage, new Set<string>()]));
  const submitted = new Set<string>();
  const responded = new Set<string>();
  const rows = getDb().prepare<[string], { id: string; stage: StageName; at: string }>(`
    SELECT t.application_id AS id, t."to" AS stage, t.at FROM transitions t
    JOIN applications a ON a.id=t.application_id WHERE a.profile_id=?
    ORDER BY t.at, t.rowid`).iterate(profileId);
  for (const { id, stage, at } of rows) {
    milestones.get(stage)!.add(id);
    if (submitted.has(id) && respondedStages.has(stage)) responded.add(id);
    if (stage === "Applied" && !submitted.has(id)) {
      submitted.add(id);
      const index = 11 + (monday(at, format) - current) / (7 * day);
      if (weeks[index]) weeks[index].applications++;
    }
  }
  const target = profile.preferences.weeklyGoal;
  const goal = { target, done: weeks[11]!.applications,
    weeksMet: target === null ? 0 : weeks.filter(week => week.applications >= target).length };
  return { funnel: Stage.options.map(stage => ({ stage, count: milestones.get(stage)!.size })),
    response: { responded: responded.size, submitted: submitted.size }, weeks, goal };
}

/** Applications first moved to Applied during the current Monday-start week in the profile's time zone. */
export const weekProgress = (profileId: string, now = new Date().toISOString()) => dashboard(profileId, now).weeks[11]!.applications;

/** The calendar month holding `at` in a time zone, as YYYY-MM. */
export function monthIn(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(at);
  return `${parts.find(p => p.type === "year")!.value}-${parts.find(p => p.type === "month")!.value}`;
}

/** The months the dashboard report offers, newest first: the current month to date, then the 12 full months before it. */
export function reportMonths(timeZone: string, now = new Date()) {
  const [year, month] = monthIn(now, timeZone).split("-").map(Number) as [number, number];
  return Array.from({ length: 13 }, (_, back) => {
    const date = new Date(Date.UTC(year, month - 1 - back, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}
