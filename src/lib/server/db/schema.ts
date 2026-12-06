import { sql } from 'drizzle-orm';
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const timestamps = {
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.default(sql`(unixepoch())`)
		.$onUpdate(() => new Date())
};

/** A household or person who gets a card. Mirrors the columns of the original spreadsheet. */
export const recipient = sqliteTable('recipient', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	firstName: text('first_name').notNull().default(''),
	lastName: text('last_name').notNull().default(''),
	/** The name exactly as it should appear on the envelope, e.g. "The Smith Family". */
	envelopeName: text('envelope_name').notNull(),
	address1: text('address1').notNull().default(''),
	address2: text('address2').notNull().default(''),
	city: text('city').notNull().default(''),
	state: text('state').notNull().default(''),
	zip: text('zip').notNull().default(''),
	country: text('country').notNull().default(''),
	email: text('email').notNull().default(''),
	phone: text('phone').notNull().default(''),
	notes: text('notes').notNull().default(''),
	/** JSON array of tags such as "Family" or "Church". Read and write it with #lib/tags.js. */
	tags: text('tags').notNull().default('[]'),
	/** Archived recipients are hidden from the list but kept for history. */
	archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
	...timestamps,
	updatedBy: text('updated_by')
});

export const cardStatuses = ['pending', 'hand_delivered', 'to_mail', 'mailed', 'skipped'] as const;
export type CardStatus = (typeof cardStatuses)[number];

/** What happened with a recipient's card in a given year. No row means "pending". */
export const card = sqliteTable(
	'card',
	{
		recipientId: text('recipient_id')
			.notNull()
			.references(() => recipient.id, { onDelete: 'cascade' }),
		year: integer('year').notNull(),
		status: text('status', { enum: cardStatuses }).notNull().default('pending'),
		/** Which batch of envelopes this card was (or will be) printed in, numbered from 1 each year. */
		printRound: integer('print_round'),
		...timestamps,
		updatedBy: text('updated_by')
	},
	(t) => [primaryKey({ columns: [t.recipientId, t.year] })]
);

/** Simple key/value settings, e.g. the return address printed on envelopes. */
export const setting = sqliteTable('setting', {
	key: text('key').primaryKey(),
	value: text('value').notNull(),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.default(sql`(unixepoch())`)
		.$onUpdate(() => new Date())
});

export type Recipient = typeof recipient.$inferSelect;
export type NewRecipient = typeof recipient.$inferInsert;
export type Card = typeof card.$inferSelect;
