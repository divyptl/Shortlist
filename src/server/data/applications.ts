import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { AddApplication, type EditApplication, type EventInput, type MoveStage } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import { applications, events, listings, matches, transitions } from "../../db/schema";
import { DataError, required } from "./errors";
import { createListing, getListing, unpackListing } from "./listings";
import { getProfile } from "./profiles";

export const getApplication = (id: string) => required(orm().select().from(applications).where(eq(applications.id, id)).get(), "Application");

export function createApplication(raw: z.input<typeof AddApplication>) {
  const input = AddApplication.parse(raw);
  return getDb().transaction(() => {
    getProfile(input.profileId);
    const listing = typeof input.listing === "string" ? getListing(input.listing) : createListing(input.listing);
    const now = new Date().toISOString();
    const application = orm().insert(applications).values({
      id: randomUUID(), profileId: input.profileId, listingId: listing.id, stage: input.stage,
      movedAt: now, createdAt: now, details: { notes: "", contacts: [], links: [], resumeVersion: null, pay: null },
    }).onConflictDoNothing().returning().get();
    if (!application) throw new DataError("conflict", "This listing is already in this profile’s pipeline.");
    orm().insert(transitions).values({ id: randomUUID(), applicationId: application.id, at: now,
      from: null, to: application.stage, actor: "user" }).run();
    return application;
  }).immediate();
}

function checkVersion(id: string, expected: number) {
  const application = getApplication(id);
  if (application.version !== expected) throw new DataError("conflict", "This application changed. Reload it and try again.");
  return application;
}

export function editApplication(id: string, input: z.infer<typeof EditApplication>) {
  return getDb().transaction(() => {
    checkVersion(id, input.expectedVersion);
    return orm().update(applications).set({ details: input.details, version: input.expectedVersion + 1 })
      .where(eq(applications.id, id)).returning().get();
  }).immediate();
}

export function moveApplication(id: string, input: z.infer<typeof MoveStage>, actor: "user" | "scheduler" = "user", now = new Date().toISOString()) {
  return getDb().transaction(() => {
    const application = checkVersion(id, input.expectedVersion);
    if (application.stage === input.stage) return application;
    orm().insert(transitions).values({ id: randomUUID(), applicationId: id, from: application.stage,
      to: input.stage, at: now, actor }).run();
    return orm().update(applications).set({ stage: input.stage, movedAt: now, version: application.version + 1 })
      .where(eq(applications.id, id)).returning().get();
  }).immediate();
}

export function applicationDetail(id: string) {
  const application = getApplication(id);
  const matched = orm().select({ score: matches.score, reasons: matches.reasons, fit: matches.fit }).from(matches)
    .where(sql`${matches.profileId} = ${application.profileId} and ${matches.listingId} = ${application.listingId}`).get();
  return { application, listing: getListing(application.listingId), match: matched ?? undefined,
    events: orm().select().from(events).where(eq(events.applicationId, id)).orderBy(events.startsAt, events.id).all(),
    history: orm().select().from(transitions).where(eq(transitions.applicationId, id)).orderBy(transitions.at, sql`rowid`).all() };
}

function groupByApp<T extends { applicationId: string }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(item.applicationId);
    if (group) group.push(item);
    else groups.set(item.applicationId, [item]);
  }
  return groups;
}

export function listApplications(profileId: string) {
  getProfile(profileId);
  const db = orm();
  const owned = db.select({ id: applications.id }).from(applications).where(eq(applications.profileId, profileId));
  const scheduled = groupByApp(db.select().from(events).where(inArray(events.applicationId, owned)).orderBy(events.startsAt, events.id).all());
  const history = groupByApp(db.select().from(transitions).where(inArray(transitions.applicationId, owned)).orderBy(transitions.at, sql`rowid`).all());
  return db.select().from(applications).innerJoin(listings, eq(listings.id, applications.listingId))
    .where(eq(applications.profileId, profileId)).orderBy(sql`${applications.movedAt} desc`, applications.id)
    .all().map(({ applications: application, listings: row }) => ({ application, listing: unpackListing(row),
      events: scheduled.get(application.id) ?? [], history: history.get(application.id) ?? [] }));
}

export function addEvent(applicationId: string, input: z.infer<typeof EventInput>) {
  getApplication(applicationId);
  return orm().insert(events).values({ ...input, applicationId, id: randomUUID() }).returning().get();
}

export const editEvent = (id: string, input: z.infer<typeof EventInput>) => required(
  orm().update(events).set(input).where(eq(events.id, id)).returning().get(), "Event");

export function deleteEvent(id: string) {
  required(orm().delete(events).where(eq(events.id, id)).returning({ id: events.id }).get(), "Event");
}
