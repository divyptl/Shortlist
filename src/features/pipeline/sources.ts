import type { z } from "zod";
import type { SourceStatus } from "../../contracts/types";

export type Source = z.infer<typeof SourceStatus>;
export type Phase = "waiting" | "syncing" | "synced" | "failed";

// A sync is abandoned by the server after four minutes; an older unfinished attempt is treated as waiting.
const stalled = 5 * 60_000;

/** Derives a source's sync phase from its status timestamps. */
export function sourcePhase(source: Source, now: number): Phase {
  const attempt = source.lastAttemptAt ? Date.parse(source.lastAttemptAt) : null;
  const success = source.lastSuccessAt ? Date.parse(source.lastSuccessAt) : null;
  const backoff = source.backoffUntil ? Date.parse(source.backoffUntil) : null;
  if (attempt !== null && (success === null || success < attempt) && (backoff === null || backoff <= attempt)) {
    return now - attempt < stalled ? "syncing" : "waiting";
  }
  if (source.lastError) return "failed";
  return success !== null ? "synced" : "waiting";
}

const boardLabels = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", smartrecruiters: "SmartRecruiters", workable: "Workable", recruitee: "Recruitee" };

export function sourceName(source: Pick<Source, "config">) {
  const config = source.config;
  if (config.provider === "remotive") return "Remotive";
  if (config.provider === "arbeitnow") return "Arbeitnow";
  if (config.provider === "adzuna") return `Adzuna · ${config.country.toUpperCase()} · ${config.query}`;
  if (config.provider === "remoteok") return "Remote OK";
  if (config.provider === "usajobs") return `USAJOBS · ${config.query}${config.location ? ` · ${config.location}` : ""}`;
  if (config.provider === "email-alerts") return `Email alerts · ${config.mailbox}`;
  if (config.provider === "program") return `Research program · ${config.name}`;
  return `${boardLabels[config.provider]} · ${config.slug}`;
}

/** The sources a first sync should run: enabled and never attempted. */
export const firstSyncTargets = (sources: Source[], now: number) =>
  sources.filter(source => source.enabled && source.lastAttemptAt === null && sourcePhase(source, now) === "waiting");
