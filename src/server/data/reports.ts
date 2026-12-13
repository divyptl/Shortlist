import type Database from "better-sqlite3";
import type { z } from "zod";
import { Id, Month, MonthlyReport, Provider, Stage } from "../../contracts/types";
import { getDb } from "../../db/client";
import { companyKey } from "../../shared/company-key";
import { local, startOfLocalDay } from "../../notifications/time";
import { DataError } from "./errors";
import { endpoint } from "./http";

type Report = z.infer<typeof MonthlyReport>;
type Source = Report["bySource"][number]["provider"];
type StageName = z.infer<typeof Stage>;
const DAY = 86_400_000;
/** Score at or above which a new listing counts as a strong match, the same 70% Today uses. */
export const STRONG_MATCH = 70;
// Withdrawn is left out: a posting can be withdrawn from Saved without ever being applied to.
const SUBMITTED = "('Applied','Online Assessment','Interviewing','Offer','Accepted','Rejected','Ghosted')";
const RESPONDED = "('Online Assessment','Interviewing','Offer','Accepted','Rejected')";
export const sourceLabels: Record<Source, string> = {
  greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", remotive: "Remotive", adzuna: "Adzuna", arbeitnow: "Arbeitnow",
  remoteok: "Remote OK", usajobs: "USAJOBS", "email-alerts": "Email alerts", smartrecruiters: "SmartRecruiters", workable: "Workable",
  recruitee: "Recruitee", program: "Research programs", manual: "Added by you",
};
const providerOf = (value: unknown): Source | null => Provider.safeParse(value).data ?? null;

/** The first and last-plus-one instants of a YYYY-MM month in the time zone. */
export function monthBounds(month: string, timezone: string) {
  const [year, index] = month.split("-").map(Number) as [number, number];
  const next = index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, "0")}`;
  return { start: startOfLocalDay(month + "-01", timezone), end: startOfLocalDay(next + "-01", timezone) };
}

/** The last full month before `now` in the time zone, by local calendar date. */
export function previousMonth(now: string, timezone: string) {
  const [year, index] = local(now, timezone).date.slice(0, 7).split("-").map(Number) as [number, number];
  return index === 1 ? `${year - 1}-12` : `${year}-${String(index - 1).padStart(2, "0")}`;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  const value = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.round(value * 10) / 10;
}

type Row = { id: string; listingId: string; stage: StageName; company: string; submitted: string; responded: string | null };

/**
 * One month of a profile's job search, with month bounds at local midnight in `timezone`. Definitions:
 * - applications: applications submitted in the month, meaning their first move into Applied or a later stage
 *   (Withdrawn excluded) happened then. Saved postings are not applications yet.
 * - responses: of those applications, how many have heard back so far: moved to Online Assessment, Interviewing,
 *   Offer, Accepted or Rejected at any time since. responseRate is responses / applications, so it stays within 0..1.
 * - medianDaysToResponse: over those responses, days from submission to the first response. Applications added
 *   straight into a response stage have no measurable wait and are left out.
 * - interviews and offers: applications moved to Interviewing, or to Offer, during the month, whenever submitted.
 * - byStage: the current stage of the month's applications.
 * - bySource: each application counts once for every job board its listing came from, or "manual" when none;
 *   strongMatches counts listings first seen in the month from that board scoring at least 70% for the profile.
 * - topCompanies: the month's applications grouped by company name (see shared/company-key), most first.
 */
export function monthlyReport(profileId: string, month: string, timezone: string, db: Database.Database = getDb()): Report {
  const { start, end } = monthBounds(month, timezone);
  const rows = db.prepare(`SELECT * FROM (SELECT a.id, a.listing_id AS listingId, a.stage, l.company,
      (SELECT min(t.at) FROM transitions t WHERE t.application_id=a.id AND t."to" IN ${SUBMITTED}) AS submitted,
      (SELECT min(t.at) FROM transitions t WHERE t.application_id=a.id AND t."to" IN ${RESPONDED}) AS responded
    FROM applications a JOIN listings l ON l.id=a.listing_id WHERE a.profile_id=?)
    WHERE submitted>=? AND submitted<? ORDER BY submitted, id`).all(profileId, start, end) as Row[];
  // Response stages are submitted stages too, so a first response is never before submission.
  const answered = (r: Row) => r.responded !== null;
  const responses = rows.filter(answered);
  const moved = db.prepare(`SELECT count(DISTINCT t.application_id) AS n FROM transitions t JOIN applications a ON a.id=t.application_id
    WHERE a.profile_id=? AND t."to"=? AND t.at>=? AND t.at<?`);
  const movedTo = (stage: StageName) => (moved.get(profileId, stage, start, end) as { n: number }).n;

  const stages = new Map<StageName, number>();
  for (const r of rows) stages.set(r.stage, (stages.get(r.stage) ?? 0) + 1);

  const providers = db.prepare(`SELECT DISTINCT json_extract(s.config,'$.provider') AS provider FROM origins o
    JOIN sources s ON s.id=o.source_id WHERE o.listing_id=?`);
  const sources = new Map<Source, { applications: number; responses: number; strongMatches: number }>();
  const tally = (provider: Source) => sources.get(provider) ?? sources.set(provider, { applications: 0, responses: 0, strongMatches: 0 }).get(provider)!;
  for (const r of rows) {
    const found = [...new Set((providers.all(r.listingId) as { provider: unknown }[]).flatMap(p => providerOf(p.provider) ?? []))];
    for (const provider of found.length ? found : ["manual" as const]) {
      const entry = tally(provider);
      entry.applications++;
      if (answered(r)) entry.responses++;
    }
  }
  const strong = db.prepare(`SELECT l.id, json_extract(s.config,'$.provider') AS provider FROM listings l
    JOIN matches m ON m.listing_id=l.id AND m.profile_id=? LEFT JOIN origins o ON o.listing_id=l.id LEFT JOIN sources s ON s.id=o.source_id
    WHERE l.first_seen_at>=? AND l.first_seen_at<? AND m.score>=?`).all(profileId, start, end, STRONG_MATCH) as { id: string; provider: unknown }[];
  const strongBy = new Map<string, Set<Source>>();
  for (const s of strong) {
    const set = strongBy.get(s.id) ?? strongBy.set(s.id, new Set()).get(s.id)!;
    const provider = providerOf(s.provider);
    if (provider) set.add(provider);
  }
  for (const set of strongBy.values()) for (const provider of set.size ? set : ["manual" as const]) tally(provider).strongMatches++;

  const companies = new Map<string, { company: string; applications: number }>();
  for (const r of rows) {
    const key = companyKey(r.company);
    const entry = companies.get(key) ?? companies.set(key, { company: r.company, applications: 0 }).get(key)!;
    entry.applications++;
  }

  return MonthlyReport.parse({
    month, applications: rows.length, responses: responses.length,
    responseRate: rows.length ? responses.length / rows.length : null,
    interviews: movedTo("Interviewing"), offers: movedTo("Offer"),
    medianDaysToResponse: median(responses.filter(r => r.responded! > r.submitted)
      .map(r => (Date.parse(r.responded!) - Date.parse(r.submitted)) / DAY)),
    byStage: Stage.options.flatMap(stage => stages.get(stage) ? [{ stage, count: stages.get(stage)! }] : []),
    bySource: [...sources].map(([provider, counts]) => ({ provider, label: sourceLabels[provider], ...counts }))
      .sort((a, b) => b.applications - a.applications || b.responses - a.responses || b.strongMatches - a.strongMatches || a.provider.localeCompare(b.provider)),
    topCompanies: [...companies.values()].sort((a, b) => b.applications - a.applications || a.company.localeCompare(b.company)).slice(0, 10),
  });
}

/**
 * The source to call out in a report: the best response rate among sources with at least 3 applications,
 * otherwise the source with the most applications. Null when nothing was applied to.
 */
export function bestSource(report: Report) {
  const rate = (s: Report["bySource"][number]) => s.responses / s.applications;
  const tried = report.bySource.filter(s => s.applications >= 3);
  if (tried.length) return { ...[...tried].sort((a, b) => rate(b) - rate(a) || b.applications - a.applications || a.label.localeCompare(b.label))[0]!, byRate: true };
  const any = report.bySource.filter(s => s.applications > 0).sort((a, b) => b.applications - a.applications || b.responses - a.responses || a.label.localeCompare(b.label));
  return any.length ? { ...any[0]!, byRate: false } : null;
}

/** GET /api/reports/monthly?profileId=&month=YYYY-MM. The month defaults to the last full month in the profile's time zone. */
export const monthlyReportGet = endpoint((_, __, q) => {
  const profileId = Id.parse(q.get("profileId"));
  const row = getDb().prepare("SELECT json_extract(settings,'$.preferences.timezone') AS timezone FROM profiles WHERE id=?")
    .get(profileId) as { timezone: string } | undefined;
  if (!row) throw new DataError("not_found", "Profile was not found.");
  const month = q.get("month") ? Month.parse(q.get("month")) : previousMonth(new Date().toISOString(), row.timezone);
  return Response.json({ data: monthlyReport(profileId, month, row.timezone) }, { headers: { "Cache-Control": "no-store" } });
});
