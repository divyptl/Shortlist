import { eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import type { DiscoveryDefaults, Provider, SourceConfig, SourceStatus } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import { removedSources, sources } from "../../db/schema";
import { alertImportStatus } from "../../notifications/imap";
import { createSource, getProfile, getWorkspaceSettings, listProfiles, listSources, sourceKey } from "../data/profiles";
import { starters } from "../../features/settings/boards";

type Config = z.infer<typeof SourceConfig>;
type Profile = ReturnType<typeof getProfile>;
type Env = Readonly<Record<string, string | undefined>>;
type Skip = { provider: z.infer<typeof Provider>; reason: string };

// Adzuna's documented country endpoints.
export const adzunaCountries = "at au be br ca ch de es fr gb in it mx nl nz pl sg us za".split(" ");
// Arbeitnow lists jobs mainly in Germany and the rest of Europe.
const arbeitnowCountries = "AT BE CH CZ DE DK ES FI FR GB IE IT LU NL NO PL PT SE".split(" ");
const typeQuery: Record<Profile["opportunities"][number], string> = {
  internship: "intern", "co-op": "co-op", research: "research", "part-time": "part time", "full-time": "graduate", freelance: "freelance",
};
export const adzunaSetup = "Register at developer.adzuna.com for a free evaluation key (choose personal job search; your call limits are shown in your Adzuna account), set ADZUNA_APP_ID and ADZUNA_APP_KEY in .env, then run docker compose up -d --force-recreate.";
/** Adzuna searches to recommend per profile: ADZUNA_SEARCHES (1 to 6), default 1, so a free evaluation key is not used up. */
export const adzunaSearches = (env: Env) => Math.min(6, Math.max(1, Math.trunc(Number(env.ADZUNA_SEARCHES?.trim() || 1)) || 1));
export const usajobsSetup = "Get a free key at developer.usajobs.gov, set USAJOBS_EMAIL (the email you registered) and USAJOBS_API_KEY in .env, then run docker compose up -d --force-recreate.";
export const alertSetup = "Set ALERT_IMPORT_ENABLED=true and the mail account (SMTP_HOST, SMTP_USER, SMTP_PASS) in .env, then run docker compose up -d --force-recreate.";
const has = (env: Env, ...names: string[]) => names.every(name => Boolean(env[name]?.trim()));
export const alertMailbox = (env: Env) => env.ALERT_MAILBOX?.trim() || "Job alerts";

/** Up to `limit` distinct search phrases: the profile's roles, else its first keyword, else its first opportunity type. */
function queries(profile: Profile, limit: number) {
  const phrases = profile.roles.length ? profile.roles : [profile.keywords[0] ?? typeQuery[profile.opportunities[0]!]];
  const seen = new Set<string>();
  return phrases.map(phrase => phrase.trim().slice(0, 240)).filter(phrase => {
    const key = phrase.toLowerCase();
    if (!phrase || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}

/** The no-configuration feeds, starter company boards and keyed searches that fit a profile. Keyed ones need operator credentials. */
export function discoveryDefaults(profile: Profile, env: Env = process.env) {
  const configs: Config[] = [{ provider: "remotive" }];
  const skipped: Skip[] = [];
  const countries = profile.countries;
  if (!countries.length || profile.remoteOnly || countries.some(code => arbeitnowCountries.includes(code))) configs.push({ provider: "arbeitnow" });
  else skipped.push({ provider: "arbeitnow", reason: "Arbeitnow lists jobs mainly in Germany and Europe, outside this profile's countries." });
  // Searches go role by role in the first covered country, then the next country, up to ADZUNA_SEARCHES (default 1).
  const covered = countries.length ? countries.map(code => code.toLowerCase()).filter(code => adzunaCountries.includes(code)).slice(0, 2) : ["us"];
  if (!has(env, "ADZUNA_APP_ID", "ADZUNA_APP_KEY")) skipped.push({ provider: "adzuna", reason: adzunaSetup });
  else if (!covered.length) skipped.push({ provider: "adzuna", reason: "Adzuna does not cover this profile's countries." });
  else configs.push(...covered.flatMap(country => queries(profile, 3).map(query => ({ provider: "adzuna" as const, country, query }))).slice(0, adzunaSearches(env)));
  // US federal roles only fit profiles open to the US.
  if (!countries.length || countries.includes("US")) {
    if (has(env, "USAJOBS_EMAIL", "USAJOBS_API_KEY")) for (const query of queries(profile, 2)) configs.push({ provider: "usajobs", query, location: null });
    else skipped.push({ provider: "usajobs", reason: usajobsSetup });
  }
  // Alert import is experimental and opt-in, so only a started but incomplete setup is reported.
  const alerts = alertImportStatus(env);
  if (alerts.ready) configs.push({ provider: "email-alerts", mailbox: alertMailbox(env) });
  else if (alerts.enabled) skipped.push({ provider: "email-alerts", reason: `Email alert import needs ${alerts.missing.join(", ")} in .env.` });
  // Every starter company board. Region tags are incomplete (many companies hire in more places than tagged), so matching
  // and the Jobs country filter sort results instead of leaving boards out.
  for (const starter of starters) configs.push(starter.board);
  return { configs, skipped };
}

/** Adds and enables fitting default sources. Sources the user paused stay paused. Pressing it re-adds sources the user removed. */
export function enableDiscoveryDefaults(profileId: string, env: Env = process.env): z.infer<typeof DiscoveryDefaults> {
  return getDb().transaction(() => {
    const { configs, skipped } = discoveryDefaults(getProfile(profileId), env);
    const ids: string[] = [];
    for (const config of configs) {
      const existing = orm().select().from(sources).where(eq(sources.configKey, sourceKey(config))).get();
      if (!existing) ids.push(createSource(config).id);
      else if (existing.enabled) ids.push(existing.id);
      else skipped.push({ provider: config.provider, reason: "Paused in Job sources. Enable it there to include it." });
    }
    return { sources: listSources().filter(source => ids.includes(source.id)), skipped };
  }).immediate();
}

const HOUR = 3_600_000;
const state = globalThis as typeof globalThis & { shortlistAutoSourcesAt?: number };
export type Maintenance = { ran: boolean; added: z.infer<typeof SourceStatus>[]; skipped: Skip[] };

/**
 * Adds every profile's missing recommended sources when automation is on. Sources the user removed stay removed and
 * paused ones stay paused; nothing is deleted, so searches for roles a profile no longer lists remain until removed.
 * Runs at most hourly unless forced; the scheduler lease serialises ticks, and the unique config key keeps it idempotent.
 */
export function autoMaintainSources(env: Env = process.env, now = new Date(), { force = false } = {}): Maintenance {
  if (!getWorkspaceSettings().autoSources) return { ran: false, added: [], skipped: [] };
  if (!force && state.shortlistAutoSourcesAt !== undefined && now.getTime() - state.shortlistAutoSourcesAt < HOUR) return { ran: false, added: [], skipped: [] };
  state.shortlistAutoSourcesAt = now.getTime();
  return getDb().transaction(() => {
    const wanted = new Map<string, Config>();
    const skipped = new Map<string, Skip>();
    for (const profile of listProfiles()) {
      const result = discoveryDefaults(profile, env);
      for (const config of result.configs) wanted.set(sourceKey(config), config);
      for (const skip of result.skipped) skipped.set(skip.provider + skip.reason, skip);
    }
    const keys = [...wanted.keys()];
    const known = new Set(keys.length ? [
      ...orm().select({ key: sources.configKey }).from(sources).where(inArray(sources.configKey, keys)).all(),
      ...orm().select({ key: removedSources.configKey }).from(removedSources).where(inArray(removedSources.configKey, keys)).all(),
    ].map(row => row.key) : []);
    const added = [...wanted].filter(([key]) => !known.has(key)).map(([, config]) => createSource(config));
    return { ran: true, added, skipped: [...skipped.values()] };
  }).immediate();
}

/** What runs without the user, for the Settings Automation panel. Only whether variables are set leaves the server. */
export function automationStatus(env: Env = process.env) {
  const alerts = alertImportStatus(env);
  const at = state.shortlistAutoSourcesAt;
  return {
    autoSources: getWorkspaceSettings().autoSources, lastRunAt: at === undefined ? null : new Date(at).toISOString(),
    adzuna: { ready: has(env, "ADZUNA_APP_ID", "ADZUNA_APP_KEY"), setup: adzunaSetup },
    usajobs: { ready: has(env, "USAJOBS_EMAIL", "USAJOBS_API_KEY"), setup: usajobsSetup },
    emailAlerts: { ...alerts, mailbox: alertMailbox(env),
      setup: alerts.enabled ? `Add ${alerts.missing.join(", ")} to .env, then run docker compose up -d --force-recreate.` : alertSetup },
  };
}
export type AutomationStatus = ReturnType<typeof automationStatus>;
