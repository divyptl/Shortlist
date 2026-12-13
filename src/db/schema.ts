import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { z } from "zod";
import { Stage, type ApplicationData, type CalendarEvent, type ListingData, type MailTestOutcome, type Match, type ProfileInput, type SourceConfig, type Transition, type SkillFit } from "../contracts/types";

const id = () => text().primaryKey();
const stage = () => text().$type<z.infer<typeof Stage>>();
const json = <T>() => text({ mode: "json" }).$type<T>().notNull();
const stageNames = sql.raw(Stage.options.map(value => "'" + value + "'").join(","));
export const profiles = sqliteTable("profiles", {
  id: id(), settings: json<z.infer<typeof ProfileInput>>(),
  createdAt: text("created_at").notNull(),
});
export const workspace = sqliteTable("workspace", {
  singleton: integer().primaryKey(), activeProfileId: text("active_profile_id").references(() => profiles.id, { onDelete: "set null" }),
  calendarTokenHash: text("calendar_token_hash"), captureTokenHash: text("capture_token_hash"),
  mailLastTest: text("mail_last_test", { mode: "json" }).$type<z.infer<typeof MailTestOutcome>>(),
  autoSources: integer("auto_sources", { mode: "boolean" }).notNull().default(true),
  /** The SCORING_VERSION stored matches were scored with; null before the first rescore. */
  scoringVersion: integer("scoring_version"),
}, t => [check("singleton_one", sql`${t.singleton} = 1`)]);
export const sources = sqliteTable("sources", {
  id: id(), configKey: text("config_key").notNull().unique(), config: json<z.infer<typeof SourceConfig>>(),
  enabled: integer({ mode: "boolean" }).notNull().default(true),
  nextPollAt: text("next_poll_at").notNull(), lastSuccessAt: text("last_success_at"), lastError: text("last_error"),
  lastAttemptAt: text("last_attempt_at"), consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  backoffUntil: text("backoff_until"),
}, t => [check("failures_nonnegative", sql`${t.consecutiveFailures} >= 0`)]);
/** Recommended sources the user deleted, so automation never adds them back. */
export const removedSources = sqliteTable("removed_sources", {
  configKey: text("config_key").primaryKey(), removedAt: text("removed_at").notNull(),
});
export const listings = sqliteTable("listings", {
  id: id(), canonicalKey: text("canonical_key").notNull().unique(), title: text().notNull(), company: text().notNull(),
  location: text(), country: text(), remote: integer({ mode: "boolean" }), opportunity: text().$type<ListingData["opportunity"]>(),
  experience: text().$type<ListingData["experience"]>(), description: text().notNull(),
  requirements: json<string[]>().default([]),
  url: text(), pay: text({ mode: "json" }).$type<ListingData["pay"]>(), postedAt: text("posted_at"), firstSeenAt: text("first_seen_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(), closedAt: text("closed_at"),
});
export const origins = sqliteTable("origins", {
  sourceId: text("source_id").notNull().references(() => sources.id), externalId: text("external_id").notNull(),
  listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }), url: text().notNull(),
}, t => [primaryKey({ columns: [t.sourceId, t.externalId] }), index("origin_listing").on(t.listingId)]);
export const matches = sqliteTable("matches", {
  profileId: text("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  score: integer().notNull(), reasons: json<z.infer<typeof Match>["reasons"]>(), fit: json<z.infer<typeof SkillFit>>().default({ met: [], missing: [], total: 0 }),
  matchedAt: text("matched_at").notNull(), sortAt: text("sort_at").notNull(),
}, t => [primaryKey({ columns: [t.profileId, t.listingId] }), index("match_rank").on(t.profileId, t.score, t.sortAt, t.listingId),
  check("score_range", sql`${t.score} between 0 and 100`)]);
export const applications = sqliteTable("applications", {
  id: id(), profileId: text("profile_id").notNull().references(() => profiles.id),
  listingId: text("listing_id").notNull().references(() => listings.id), stage: stage().notNull(),
  version: integer().notNull().default(0), details: json<ApplicationData["details"]>(),
  createdAt: text("created_at").notNull(), movedAt: text("moved_at").notNull(), followedUpAt: text("followed_up_at"),
}, t => [uniqueIndex("app_profile_listing").on(t.profileId, t.listingId),
  index("app_pipeline").on(t.profileId, t.stage, t.movedAt), check("valid_stage", sql`${t.stage} in (${stageNames})`)]);
export const transitions = sqliteTable("transitions", {
  id: id(), applicationId: text("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  from: stage(), to: stage().notNull(),
  actor: text().$type<z.infer<typeof Transition>["actor"]>().notNull(), at: text().notNull(),
}, t => [
  index("app_history").on(t.applicationId, t.at),
  check("valid_transition_from", sql`${t.from} is null or ${t.from} in (${stageNames})`),
  check("valid_transition_to", sql`${t.to} in (${stageNames})`),
  check("stage_changed", sql`${t.from} is null or ${t.from} <> ${t.to}`),
  check("valid_actor", sql`${t.actor} in ('user', 'scheduler', 'import')`),
]);
export const events = sqliteTable("events", {
  id: id(), applicationId: text("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  kind: text().$type<z.infer<typeof CalendarEvent>["kind"]>().notNull(), title: text().notNull(),
  startsAt: text("starts_at").notNull(), endsAt: text("ends_at"),
}, t => [
  index("upcoming").on(t.startsAt),
  check("valid_event_kind", sql`${t.kind} in ('deadline', 'interview', 'assessment')`),
  check("event_end_after_start", sql`${t.endsAt} is null or ${t.endsAt} > ${t.startsAt}`),
]);
export const leases = sqliteTable("leases", {
  name: text().primaryKey(), owner: text().notNull(), expiresAt: text("expires_at").notNull(),
});
export const deliveries = sqliteTable("deliveries", {
  id: id(), profileId: text("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  dedupeKey: text("dedupe_key").notNull().unique(), kind: text().notNull(),
  payload: json<Record<string, unknown>>(), dueAt: text("due_at").notNull(), attempts: integer().notNull().default(0),
  claimedUntil: text("claimed_until"), claimedBy: text("claimed_by"), sentAt: text("sent_at"), lastError: text("last_error"),
}, t => [index("delivery_due").on(t.sentAt, t.dueAt)]);
