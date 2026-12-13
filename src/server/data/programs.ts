import { and, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import type { ProgramStatus, SourceConfig } from "../../contracts/types";
import { orm } from "../../db/client";
import { listings, origins, sources } from "../../db/schema";
import { programKey } from "../../features/settings/programs";
import { DataError } from "./errors";
import { listSources } from "./profiles";

type ProgramData = z.infer<typeof ProgramStatus>;
const isProgram = sql`json_extract(${sources.config}, '$.provider') = 'program'`;

/** Watched research programs by institute and name, each with the listing that stands for it and its latest noticed change. */
export function listPrograms(): ProgramData[] {
  const extras = new Map(orm().select({ id: sources.id, changes: sources.programChanges }).from(sources).where(isProgram).all()
    .map(row => [row.id, row.changes]));
  const byName = (config: { institute: string; name: string }) => config.institute + "\u0000" + config.name;
  return listSources().filter(source => source.config.provider === "program")
    .sort((a, b) => byName(a.config as { institute: string; name: string }).localeCompare(byName(b.config as { institute: string; name: string }), "en"))
    .map(source => {
    const config = source.config as Extract<z.infer<typeof SourceConfig>, { provider: "program" }>;
    const listing = orm().select({ id: listings.id, postedAt: listings.postedAt }).from(origins)
      .innerJoin(listings, eq(listings.id, origins.listingId))
      .where(and(eq(origins.sourceId, source.id), eq(origins.externalId, `program:${config.url}`))).get();
    let changes: string[] = [];
    try { const parsed = JSON.parse(extras.get(source.id) ?? "[]") as unknown; if (Array.isArray(parsed)) changes = parsed.filter((line): line is string => typeof line === "string").slice(0, 20).map(line => line.slice(0, 500)); }
    catch { changes = []; }
    return { source, listingId: listing?.id ?? null, changedAt: listing?.postedAt ?? null, changes };
  });
}

/** Refuses a second program for the same page, whatever its name. */
export function assertNewProgram(url: string) {
  const key = programKey(url);
  const taken = listSources().some(source => source.config.provider === "program" && programKey(source.config.url) === key);
  if (taken) throw new DataError("conflict", "This program page is already watched.");
}

/** Sets or clears a program's deadline; other sources have none. */
export function setProgramDeadline(id: string, deadline: string | null) {
  const updated = orm().update(sources).set({ deadline }).where(and(eq(sources.id, id), isProgram)).returning({ id: sources.id }).get();
  if (!updated) throw new DataError("not_found", "Program not found.");
  return listPrograms().find(program => program.source.id === id)!;
}
