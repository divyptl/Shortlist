ALTER TABLE `listings` ADD `requirements` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `matches` ADD `fit` text DEFAULT '{"met":[],"missing":[],"total":0}' NOT NULL;
--> statement-breakpoint
UPDATE `profiles` SET `settings` = json_set(`settings`, '$.skills', json('[]'), '$.graduationYear', json('null'))
WHERE json_type(`settings`, '$.skills') IS NULL OR json_type(`settings`, '$.graduationYear') IS NULL;
