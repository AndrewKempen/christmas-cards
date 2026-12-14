CREATE TABLE `recipient_event` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recipient_id` text NOT NULL,
	`year` integer NOT NULL,
	`at` integer DEFAULT (unixepoch()) NOT NULL,
	`by` text,
	`kind` text NOT NULL,
	`detail` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`recipient_id`) REFERENCES `recipient`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `recipient_event_recipient_idx` ON `recipient_event` (`recipient_id`,`at`);--> statement-breakpoint
-- Start everyone's history from what's already known: when they were added,
-- and each year's card as it stands now.
INSERT INTO `recipient_event` (`recipient_id`, `year`, `at`, `by`, `kind`, `detail`)
SELECT `id`,
	CAST(strftime('%Y', `created_at`, 'unixepoch') AS integer)
		- (strftime('%m', `created_at`, 'unixepoch') = '01'),
	`created_at`, NULL, 'created', '{"source":"history"}'
FROM `recipient`;
--> statement-breakpoint
INSERT INTO `recipient_event` (`recipient_id`, `year`, `at`, `by`, `kind`, `detail`)
SELECT `recipient_id`, `year`, `updated_at`, `updated_by`, 'card',
	json_object(
		'source', 'history',
		'from', json_object('status', 'pending', 'round', NULL),
		'to', json_object('status', `status`, 'round', `print_round`)
	)
FROM `card`
WHERE `status` != 'pending' OR `print_round` IS NOT NULL;
