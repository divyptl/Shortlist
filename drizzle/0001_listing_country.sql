ALTER TABLE `listings` ADD `country` text;
--> statement-breakpoint
UPDATE profiles SET settings = json_set(settings, '$.countries', json('[]')) WHERE json_type(settings, '$.countries') IS NULL;
