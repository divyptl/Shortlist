CREATE TABLE `applications` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`stage` text NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`details` text NOT NULL,
	`created_at` text NOT NULL,
	`moved_at` text NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_stage" CHECK("applications"."stage" in ('Saved','Applied','Online Assessment','Interviewing','Offer','Accepted','Rejected','Ghosted','Withdrawn'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `app_profile_listing` ON `applications` (`profile_id`,`listing_id`);--> statement-breakpoint
CREATE INDEX `app_pipeline` ON `applications` (`profile_id`,`stage`,`moved_at`);--> statement-breakpoint
CREATE TABLE `deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`due_at` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`claimed_until` text,
	`claimed_by` text,
	`sent_at` text,
	`last_error` text,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_dedupe_key_unique` ON `deliveries` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `delivery_due` ON `deliveries` (`sent_at`,`due_at`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "valid_event_kind" CHECK("events"."kind" in ('deadline', 'interview', 'assessment')),
	CONSTRAINT "event_end_after_start" CHECK("events"."ends_at" is null or "events"."ends_at" > "events"."starts_at")
);
--> statement-breakpoint
CREATE INDEX `upcoming` ON `events` (`starts_at`);--> statement-breakpoint
CREATE TABLE `leases` (
	`name` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `listings` (
	`id` text PRIMARY KEY NOT NULL,
	`canonical_key` text NOT NULL,
	`title` text NOT NULL,
	`company` text NOT NULL,
	`location` text,
	`remote` integer,
	`opportunity` text,
	`experience` text,
	`description` text NOT NULL,
	`url` text,
	`pay` text,
	`posted_at` text,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`closed_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listings_canonical_key_unique` ON `listings` (`canonical_key`);--> statement-breakpoint
CREATE TABLE `matches` (
	`profile_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`score` integer NOT NULL,
	`reasons` text NOT NULL,
	`matched_at` text NOT NULL,
	`sort_at` text NOT NULL,
	PRIMARY KEY(`profile_id`, `listing_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "score_range" CHECK("matches"."score" between 0 and 100)
);
--> statement-breakpoint
CREATE INDEX `match_rank` ON `matches` (`profile_id`,`score`,`sort_at`,`listing_id`);--> statement-breakpoint
CREATE TABLE `origins` (
	`source_id` text NOT NULL,
	`external_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`url` text NOT NULL,
	PRIMARY KEY(`source_id`, `external_id`),
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `origin_listing` ON `origins` (`listing_id`);--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`settings` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`config_key` text NOT NULL,
	`config` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`next_poll_at` text NOT NULL,
	`last_success_at` text,
	`last_error` text,
	`last_attempt_at` text,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`backoff_until` text,
	CONSTRAINT "failures_nonnegative" CHECK("sources"."consecutive_failures" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_config_key_unique` ON `sources` (`config_key`);--> statement-breakpoint
CREATE TABLE `transitions` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`from` text,
	`to` text NOT NULL,
	`actor` text NOT NULL,
	`at` text NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "valid_transition_from" CHECK("transitions"."from" is null or "transitions"."from" in ('Saved','Applied','Online Assessment','Interviewing','Offer','Accepted','Rejected','Ghosted','Withdrawn')),
	CONSTRAINT "valid_transition_to" CHECK("transitions"."to" in ('Saved','Applied','Online Assessment','Interviewing','Offer','Accepted','Rejected','Ghosted','Withdrawn')),
	CONSTRAINT "stage_changed" CHECK("transitions"."from" is null or "transitions"."from" <> "transitions"."to"),
	CONSTRAINT "valid_actor" CHECK("transitions"."actor" in ('user', 'scheduler', 'import'))
);
--> statement-breakpoint
CREATE INDEX `app_history` ON `transitions` (`application_id`,`at`);--> statement-breakpoint
CREATE TABLE `workspace` (
	`singleton` integer PRIMARY KEY NOT NULL,
	`active_profile_id` text,
	`calendar_token_hash` text,
	FOREIGN KEY (`active_profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "singleton_one" CHECK("workspace"."singleton" = 1)
);
--> statement-breakpoint
INSERT INTO `workspace` (`singleton`) VALUES (1);
