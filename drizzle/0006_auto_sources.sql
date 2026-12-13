CREATE TABLE `removed_sources` (
	`config_key` text PRIMARY KEY NOT NULL,
	`removed_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `workspace` ADD `auto_sources` integer DEFAULT true NOT NULL;
--> statement-breakpoint
-- Sources removed before this release were never recorded, so a workspace already in use starts with automation off.
UPDATE `workspace` SET `auto_sources` = NOT (EXISTS (SELECT 1 FROM `sources`) OR EXISTS (SELECT 1 FROM `profiles`));
