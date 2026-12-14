import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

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
	/** The name exactly as it should appear on the envelope, e.g. "The Smith Family". */
	envelopeName: text('envelope_name').notNull(),
	/**
	 * JSON array of the people in the household, each { first, last }.
	 * Read and write it with #lib/people.js.
	 */
	people: text('people').notNull().default('[]'),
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

export const cardStatuses = [
	'pending',
	'hand_delivered',
	'to_mail',
	'mailed',
	'returned',
	'skipped'
] as const;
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

export const eventKinds = [
	'created',
	'changed',
	'card',
	'archived',
	'restored',
	'merged',
	'printed'
] as const;
export type EventKind = (typeof eventKinds)[number];

/**
 * One thing that happened to a recipient, kept forever so their history can be read
 * year after year. What changed is in `detail` as JSON; see #lib/history.js.
 */
export const recipientEvent = sqliteTable(
	'recipient_event',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		recipientId: text('recipient_id')
			.notNull()
			.references(() => recipient.id, { onDelete: 'cascade' }),
		/** The card season the event belongs to (for card events, the card's year). */
		year: integer('year').notNull(),
		at: integer('at', { mode: 'timestamp' })
			.notNull()
			.default(sql`(unixepoch())`),
		by: text('by'),
		kind: text('kind', { enum: eventKinds }).notNull(),
		detail: text('detail').notNull().default('{}')
	},
	(t) => [index('recipient_event_recipient_idx').on(t.recipientId, t.at)]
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
export type RecipientEvent = typeof recipientEvent.$inferSelect;
