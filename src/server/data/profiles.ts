import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { getDb, orm } from "../../db/client";
import { listings, origins, profiles, removedSources, workspace, sources } from "../../db/schema";
import { ProfileInput, type Resume, type SourceConfig } from "../../contracts/types";
import { setWatched, WATCH_LIMIT } from "../../shared/watch-list";
import { DataError, required } from "./errors";
import { rebuildProfileMatches } from "./matching";

function unpackProfile(row: typeof profiles.$inferSelect) {
  return { ...ProfileInput.parse(row.settings), id: row.id, createdAt: row.createdAt };
}

export const listProfiles = () => orm().select().from(profiles).orderBy(profiles.createdAt, profiles.id).all().map(unpackProfile);
export const getProfile = (id: string) => unpackProfile(required(orm().select().from(profiles).where(eq(profiles.id, id)).get(), "Profile"));
export const getWorkspace = () => required(orm().select({ activeProfileId: workspace.activeProfileId }).from(workspace).get(), "Workspace");
// Kept apart from getWorkspace, which backups spread into their strict format.
export const getWorkspaceSettings = () => required(orm().select({ activeProfileId: workspace.activeProfileId, autoSources: workspace.autoSources,
  combineEmails: workspace.combineEmails, pruneFailing: workspace.pruneFailing }).from(workspace).get(), "Workspace");

/** Changes only the settings given; undefined leaves a setting as it is. */
export function setWorkspaceSettings(patch: { autoSources?: boolean; combineEmails?: boolean; pruneFailing?: boolean }) {
  const changes: { autoSources?: boolean; combineEmails?: boolean; pruneFailing?: boolean } = {};
  if (patch.autoSources !== undefined) changes.autoSources = patch.autoSources;
  if (patch.combineEmails !== undefined) changes.combineEmails = patch.combineEmails;
  if (patch.pruneFailing !== undefined) changes.pruneFailing = patch.pruneFailing;
  if (Object.keys(changes).length) orm().update(workspace).set(changes).where(eq(workspace.singleton, 1)).run();
  return getWorkspaceSettings();
}

export const setAutoSources = (autoSources: boolean) => setWorkspaceSettings({ autoSources });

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
      const current = getProfile(id);
      // The resume changes only through its own upload and remove routes, so profile edits keep it.
      settings.resume = current.resume;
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

/** Watches or unwatches one company. Matches do not depend on the watch list, so they are not rebuilt. */
export function setWatch(id: string, company: string, watch: boolean) {
  return getDb().transaction(() => {
    const { id: _id, createdAt: _created, ...settings } = getProfile(id);
    void _id; void _created;
    const watchCompanies = setWatched(settings.preferences.watchCompanies, company, watch);
    if (!watchCompanies) throw new DataError("invalid_input", `You can watch up to ${WATCH_LIMIT} companies. Remove one on your profile first.`);
    orm().update(profiles).set({ settings: ProfileInput.parse({ ...settings, preferences: { ...settings.preferences, watchCompanies } }) })
      .where(eq(profiles.id, id)).run();
    return getProfile(id);
  }).immediate();
}

function unpackSource({ configKey: _key, programChanges: _changes, ...source }: typeof sources.$inferSelect) {
  void _key; void _changes;
  return source;
}

export const listSources = () => orm().select().from(sources).orderBy(sources.id).all().map(unpackSource);

export function sourceKey(config: z.infer<typeof SourceConfig>) {
  return JSON.stringify(config, Object.keys(config).sort());
}

/** Adding a source again, by hand or by restore, lets automation manage it again. */
export function createSource(config: z.infer<typeof SourceConfig>) {
  orm().delete(removedSources).where(eq(removedSources.configKey, sourceKey(config))).run();
  const row = orm().insert(sources).values({ configKey: sourceKey(config), config,
    id: randomUUID(), nextPollAt: new Date().toISOString() }).onConflictDoNothing().returning().get();
  if (!row) throw new DataError("conflict", "This source is already configured.");
  return unpackSource(row);
}

export function enableSource(id: string, enabled: boolean) {
  return unpackSource(required(orm().update(sources).set({ enabled }).where(eq(sources.id, id)).returning().get(), "Source"));
}

/** Replaces or clears the profile's resume skills and rebuilds its matches. */
export function setResume(id: string, resume: z.infer<typeof Resume> | null) {
  return getDb().transaction(() => {
    const { id: _id, createdAt: _created, ...settings } = getProfile(id);
    void _id; void _created;
    orm().update(profiles).set({ settings: ProfileInput.parse({ ...settings, resume }) }).where(eq(profiles.id, id)).run();
    rebuildProfileMatches(id);
    return getProfile(id);
  }).immediate();
}

/**
 * Removes a source. Its attribution goes with it, and listings that no other source found and no
 * application tracks are deleted along with their matches. Tracked listings stay. Its config is remembered so
 * automation does not add it back.
 */
export function deleteSource(id: string) {
  getDb().transaction(() => {
    const { configKey } = required(orm().select({ configKey: sources.configKey }).from(sources).where(eq(sources.id, id)).get(), "Source");
    orm().insert(removedSources).values({ configKey, removedAt: new Date().toISOString() }).onConflictDoNothing().run();
    const orphaned = sql`${listings.id} in (select o.listing_id from origins o where o.source_id = ${id})
      and not exists (select 1 from origins o2 where o2.listing_id = ${listings.id} and o2.source_id <> ${id})
      and not exists (select 1 from applications a where a.listing_id = ${listings.id})`;
    const doomed = orm().select({ id: listings.id }).from(listings).where(orphaned).all().map(row => row.id);
    orm().delete(origins).where(eq(origins.sourceId, id)).run();
    for (const listingId of doomed) orm().delete(listings).where(eq(listings.id, listingId)).run();
    orm().delete(sources).where(eq(sources.id, id)).run();
  }).immediate();
}
