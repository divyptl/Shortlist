import { eq } from "drizzle-orm";
import type { z } from "zod";
import type { DiscoveryDefaults, Provider, SourceConfig } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import { sources } from "../../db/schema";
import { createSource, getProfile, listSources, sourceKey } from "../data/profiles";
import { filterStarters, profileRegions } from "../../features/settings/boards";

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

/** The no-configuration feeds and starter company boards that fit a profile. Adzuna also needs operator credentials. */
export function discoveryDefaults(profile: Profile, env: Env = process.env) {
  const configs: Config[] = [{ provider: "remotive" }];
  const skipped: Skip[] = [];
  const countries = profile.countries;
  if (!countries.length || profile.remoteOnly || countries.some(code => arbeitnowCountries.includes(code))) configs.push({ provider: "arbeitnow" });
  else skipped.push({ provider: "arbeitnow", reason: "Arbeitnow lists jobs mainly in Germany and Europe, outside this profile's countries." });
  const country = countries.length ? countries.map(code => code.toLowerCase()).find(code => adzunaCountries.includes(code)) : "us";
  if (!env.ADZUNA_APP_ID?.trim() || !env.ADZUNA_APP_KEY?.trim()) {
    skipped.push({ provider: "adzuna", reason: "Set ADZUNA_APP_ID and ADZUNA_APP_KEY in .env and restart to add Adzuna." });
  } else if (!country) {
    skipped.push({ provider: "adzuna", reason: "Adzuna does not cover this profile's countries." });
  } else {
    const query = (profile.roles[0] ?? profile.keywords[0] ?? typeQuery[profile.opportunities[0]!]).slice(0, 240);
    configs.push({ provider: "adzuna", country, query });
  }
  // Company boards that fit the profile's opportunity types and regions, so discovery starts with real employers.
  for (const starter of filterStarters(profile.opportunities, profileRegions(profile.countries, profile.remoteOnly))) configs.push(starter.board);
  return { configs, skipped };
}

/** Adds and enables fitting default sources. Sources the user paused stay paused. */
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
