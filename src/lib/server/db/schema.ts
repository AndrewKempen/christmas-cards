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

/** The Google account whose contacts sync with the list. There's at most one row ('default'). */
export const googleAccount = sqliteTable('google_account', {
	id: text('id').primaryKey(),
	email: text('email').notNull(),
	/** Encrypted with a key derived from GOOGLE_CLIENT_SECRET. */
	refreshToken: text('refresh_token').notNull(),
	accessToken: text('access_token'),
	accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp' }),
	lastSyncedAt: integer('last_synced_at', { mode: 'timestamp' }),
	...timestamps,
	updatedBy: text('updated_by')
});

/** Which Google contact a recipient is synced with, and the values both had after the last sync. */
export const googleLink = sqliteTable('google_link', {
	recipientId: text('recipient_id')
		.primaryKey()
		.references(() => recipient.id, { onDelete: 'cascade' }),
	resourceName: text('resource_name').notNull().unique(),
	/** JSON of the synced fields, used to tell which side changed since. */
	base: text('base'),
	syncedAt: integer('synced_at', { mode: 'timestamp' })
		.notNull()
		.default(sql`(unixepoch())`)
});

export type Recipient = typeof recipient.$inferSelect;
export type NewRecipient = typeof recipient.$inferInsert;
export type Card = typeof card.$inferSelect;
