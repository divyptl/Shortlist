import { and, desc, eq, gte, isNotNull } from "drizzle-orm";
import type { z } from "zod";
import type { RemovedSource, SourceConfig } from "../../contracts/types";
import { orm } from "../../db/client";
import { removedSources, sources } from "../../db/schema";
import { removalReason, shouldRemove } from "../../shared/source-health";
import { deleteSource, getWorkspaceSettings } from "../data/profiles";

type Config = z.infer<typeof SourceConfig>;
const DAY = 86_400_000;
/** Automatic removals Settings lists, so you can see what went and add a board back. */
export const REMOVED_WINDOW_DAYS = 30;

/**
 * Removes company boards that keep failing (rules in src/shared/source-health.ts), when the workspace allows it.
 * Each is recorded with its reason, so automation does not add it back. Returns the removed configurations.
 */
export function pruneFailingSources(now = new Date()): Config[] {
  if (!getWorkspaceSettings().pruneFailing) return [];
  const removed: Config[] = [];
  for (const source of orm().select().from(sources).where(eq(sources.enabled, true)).all()) {
    if (!shouldRemove(source, now)) continue;
    deleteSource(source.id);
    orm().update(removedSources).set({ removedAt: now.toISOString(), reason: removalReason(source) })
      .where(eq(removedSources.configKey, source.configKey)).run();
    removed.push(source.config);
  }
  return removed;
}

/** Boards Shortlist removed on its own in the last REMOVED_WINDOW_DAYS days, newest first. Adding one again clears its entry. */
export function recentlyRemovedSources(now = new Date()): z.infer<typeof RemovedSource>[] {
  const since = new Date(now.getTime() - REMOVED_WINDOW_DAYS * DAY).toISOString();
  return orm().select().from(removedSources)
    .where(and(isNotNull(removedSources.reason), gte(removedSources.removedAt, since)))
    .orderBy(desc(removedSources.removedAt)).all()
    .map(row => ({ config: JSON.parse(row.configKey) as Config, removedAt: row.removedAt, reason: row.reason! }));
}
