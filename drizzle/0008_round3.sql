CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`company` text NOT NULL,
	`company_key` text NOT NULL,
	`position` text,
	`url` text,
	`email` text,
	`connected_on` text,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "valid_contact_source" CHECK("contacts"."source" in ('linkedin', 'manual'))
);
--> statement-breakpoint
CREATE INDEX `contact_company` ON `contacts` (`company_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `contact_person` ON `contacts` (`name`,`company_key`);--> statement-breakpoint
CREATE TABLE `hidden_companies` (
	`profile_id` text NOT NULL,
	`company_key` text NOT NULL,
	`company` text NOT NULL,
	`hidden_at` text NOT NULL,
	PRIMARY KEY(`profile_id`, `company_key`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `hidden_listings` (
	`profile_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`hidden_at` text NOT NULL,
	PRIMARY KEY(`profile_id`, `listing_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `message_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`channel` text NOT NULL,
	`subject` text,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "valid_template_channel" CHECK("message_templates"."channel" in ('email', 'linkedin'))
);
--> statement-breakpoint
ALTER TABLE `workspace` ADD `combine_emails` integer DEFAULT true NOT NULL;