import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { getDb, orm } from "../../db/client";
import { profiles, workspace, sources } from "../../db/schema";
import { ProfileInput, type SourceConfig } from "../../contracts/types";
import { DataError, required } from "./errors";
import { rebuildProfileMatches } from "./matching";

function unpackProfile(row: typeof profiles.$inferSelect) {
  return { ...ProfileInput.parse(row.settings), id: row.id, createdAt: row.createdAt };
}

export const listProfiles = () => orm().select().from(profiles).orderBy(profiles.createdAt, profiles.id).all().map(unpackProfile);
export const getProfile = (id: string) => unpackProfile(required(orm().select().from(profiles).where(eq(profiles.id, id)).get(), "Profile"));
export const getWorkspace = () => required(orm().select({ activeProfileId: workspace.activeProfileId }).from(workspace).get(), "Workspace");

export function selectProfile(id: string) {
  return getDb().transaction(() => {
    getProfile(id);
    orm().update(workspace).set({ activeProfileId: id }).where(eq(workspace.singleton, 1)).run();
    return getWorkspace();
  }).immediate();
}

export function saveProfile(input: z.input<typeof ProfileInput>, id?: string) {
  const settings = ProfileInput.parse(input);
  return getDb().transaction(() => {
    const profileId = id ?? randomUUID();
    if (id) {
      getProfile(id);
      orm().update(profiles).set({ settings }).where(eq(profiles.id, id)).run();
    } else {
      orm().insert(profiles).values({ id: profileId, settings, createdAt: new Date().toISOString() }).run();
      selectProfile(profileId);
    }
    const profile = getProfile(profileId);
    rebuildProfileMatches(profileId);
    return profile;
  }).immediate();
}

/** Changes only the weekly goal. Matches do not depend on it, so they are not rebuilt. */
export function setWeeklyGoal(id: string, weeklyGoal: number | null) {
  return getDb().transaction(() => {
    const profile = getProfile(id);
    const { id: _id, createdAt: _created, ...settings } = profile;
    void _id; void _created;
    orm().update(profiles).set({ settings: ProfileInput.parse({ ...settings, preferences: { ...settings.preferences, weeklyGoal } }) })
      .where(eq(profiles.id, id)).run();
    return getProfile(id);
  }).immediate();
}

function unpackSource({ configKey: _key, ...source }: typeof sources.$inferSelect) {
  void _key;
  return source;
}

export const listSources = () => orm().select().from(sources).orderBy(sources.id).all().map(unpackSource);

export function sourceKey(config: z.infer<typeof SourceConfig>) {
  return JSON.stringify(config, Object.keys(config).sort());
}

export function createSource(config: z.infer<typeof SourceConfig>) {
  const row = orm().insert(sources).values({ configKey: sourceKey(config), config,
    id: randomUUID(), nextPollAt: new Date().toISOString() }).onConflictDoNothing().returning().get();
  if (!row) throw new DataError("conflict", "This source is already configured.");
  return unpackSource(row);
}

export function enableSource(id: string, enabled: boolean) {
  return unpackSource(required(orm().update(sources).set({ enabled }).where(eq(sources.id, id)).returning().get(), "Source"));
}
