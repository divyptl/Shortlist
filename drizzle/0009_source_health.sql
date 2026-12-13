ALTER TABLE `removed_sources` ADD `reason` text;--> statement-breakpoint
ALTER TABLE `sources` ADD `failing_since` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `prune_failing` integer DEFAULT true NOT NULL;--> statement-breakpoint
-- Sources already failing start counting from their latest attempt, so none is removed sooner than the rules allow.
UPDATE `sources` SET `failing_since` = `last_attempt_at` WHERE `consecutive_failures` > 0 AND `last_attempt_at` IS NOT NULL;
