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

/**
 * One-click apply from Jobs: tracks the listing at Applied, or moves it there from Saved. A later stage is left as it is.
 * movedAt becomes now when the stage changes, so the follow-up reminder counts from the moment you applied.
 */
export function applyToListing(profileId: string, listingId: string, now = new Date().toISOString()) {
  return getDb().transaction(() => {
    getProfile(profileId);
    getListing(listingId);
    const existing = orm().select().from(applications)
      .where(sql`${applications.profileId} = ${profileId} and ${applications.listingId} = ${listingId}`).get();
    if (!existing) {
      const application = orm().insert(applications).values({
        id: randomUUID(), profileId, listingId, stage: "Applied", movedAt: now, createdAt: now,
        details: { notes: "", contacts: [], links: [], resumeVersion: null, pay: null },
      }).returning().get();
      orm().insert(transitions).values({ id: randomUUID(), applicationId: application.id, at: now, from: null, to: "Applied", actor: "user" }).run();
      return { application, created: true, previousStage: null };
    }
    if (existing.stage !== "Saved") return { application: existing, created: false, previousStage: existing.stage };
    return { application: moveApplication(existing.id, { stage: "Applied", expectedVersion: existing.version }, "user", now), created: false, previousStage: existing.stage };
  }).immediate();
}

/**
 * Reverses a one-click apply that moved a tracked listing from Saved: removes that Saved→Applied transition and restores
 * Saved with the stage time it had before, so reports and the dashboard never count the undone apply. Fails with a
 * conflict if the application changed since (expectedVersion) or its latest stage change is not that apply.
 */
export function undoApply(id: string, listingId: string, expectedVersion: number) {
  return getDb().transaction(() => {
    const application = checkVersion(id, expectedVersion);
    if (application.listingId !== listingId) throw new DataError("not_found", "Application was not found.");
    const [last, previous] = orm().select().from(transitions).where(eq(transitions.applicationId, id))
      .orderBy(sql`${transitions.at} desc`, sql`rowid desc`).limit(2).all();
    if (application.stage !== "Applied" || !last || last.from !== "Saved" || last.to !== "Applied" || last.actor !== "user") {
      throw new DataError("conflict", "This application changed. Reload it and try again.");
    }
    orm().delete(transitions).where(eq(transitions.id, last.id)).run();
    return orm().update(applications).set({ stage: "Saved", movedAt: previous?.at ?? application.createdAt, version: application.version + 1 })
      .where(eq(applications.id, id)).returning().get();
  }).immediate();
}

/** Deletes an application with its history and events. expectedVersion, when given, guards against deleting one that changed since. */
export function deleteApplication(id: string, expectedVersion?: number) {
  getDb().transaction(() => {
    if (expectedVersion !== undefined) checkVersion(id, expectedVersion);
    required(orm().delete(applications).where(eq(applications.id, id)).returning({ id: applications.id }).get(), "Application");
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
