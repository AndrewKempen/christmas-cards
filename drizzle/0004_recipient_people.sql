ALTER TABLE `recipient` ADD `people` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- Each household's existing first and last name becomes its first person.
-- Combined names such as "Jonathan & Sabrina" are kept as typed, not split.
UPDATE `recipient`
SET `people` = json_array(json_object('first', trim(`first_name`), 'last', trim(`last_name`)))
WHERE trim(`first_name`) != '' OR trim(`last_name`) != '';--> statement-breakpoint
ALTER TABLE `recipient` DROP COLUMN `first_name`;--> statement-breakpoint
ALTER TABLE `recipient` DROP COLUMN `last_name`;
