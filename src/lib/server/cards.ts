import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.js';
import { card, cardStatuses, type CardStatus } from './db/schema.js';
import { cardEventStatements, type CardMove } from './history.js';
import type { CardState, EventSource } from '#lib/history.js';

/** Statuses where a print round doesn't make sense, so it's cleared. */
const CLEARS_ROUND: CardStatus[] = ['pending', 'hand_delivered', 'skipped'];
// 'returned' keeps its round, so you can see which batch the bounced card went out in.

export const isCardStatus = (v: unknown): v is CardStatus =>
	typeof v === 'string' && (cardStatuses as readonly string[]).includes(v);

export type CardChange =
	| { kind: 'status'; status: CardStatus }
	/** Put people in a print round, which also marks them "to mail". */
	| { kind: 'round'; round: number }
	| { kind: 'clearRound' };

const PENDING: CardState = { status: 'pending', round: null };

/** What a card becomes after a change. */
export const applyCardChange = (from: CardState, change: CardChange): CardState => {
	if (change.kind === 'round') return { status: 'to_mail', round: change.round };
	if (change.kind === 'clearRound') return { ...from, round: null };
	return { status: change.status, round: CLEARS_ROUND.includes(change.status) ? null : from.round };
};

/** Current card state for each of `ids` in a year (pending if there's no row). */
export const cardStates = async (db: Db, ids: string[], year: number) => {
	const wanted = new Set(ids);
	// Reading the whole year is cheap at this size and avoids D1's limit on bound parameters.
	const rows = await db
		.select({ id: card.recipientId, status: card.status, round: card.printRound })
		.from(card)
		.where(eq(card.year, year));
	const states = new Map<string, CardState>(ids.map((id) => [id, PENDING]));
	for (const r of rows)
		if (wanted.has(r.id)) states.set(r.id, { status: r.status, round: r.round });
	return states;
};

export const updateCards = async (
	db: Db,
	{
		ids,
		year,
		change,
		by,
		source
	}: { ids: string[]; year: number; change: CardChange; by: string; source?: EventSource }
) => {
	if (ids.length === 0) return;
	const now = sql`(unixepoch())`;
	const before = await cardStates(db, ids, year);
	const moves: CardMove[] = ids.map((recipientId) => {
		const from = before.get(recipientId) ?? PENDING;
		return { recipientId, from, to: applyCardChange(from, change) };
	});

	const statements = ids.map((recipientId): BatchItem<'sqlite'> => {
		if (change.kind === 'round') {
			return db
				.insert(card)
				.values({ recipientId, year, status: 'to_mail', printRound: change.round, updatedBy: by })
				.onConflictDoUpdate({
					target: [card.recipientId, card.year],
					set: { status: 'to_mail', printRound: change.round, updatedBy: by, updatedAt: now }
				});
		}
		if (change.kind === 'clearRound') {
			return db
				.insert(card)
				.values({ recipientId, year, printRound: null, updatedBy: by })
				.onConflictDoUpdate({
					target: [card.recipientId, card.year],
					set: { printRound: null, updatedBy: by, updatedAt: now }
				});
		}
		const clear = CLEARS_ROUND.includes(change.status);
		return db
			.insert(card)
			.values({ recipientId, year, status: change.status, printRound: null, updatedBy: by })
			.onConflictDoUpdate({
				target: [card.recipientId, card.year],
				set: {
					status: change.status,
					...(clear ? { printRound: null } : {}),
					updatedBy: by,
					updatedAt: now
				}
			});
	});

	statements.push(...(await cardEventStatements(db, { moves, year, by, source })));
	await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
};

/** Reads the change described by a bulk/quick action form. */
export const readCardChange = (form: FormData): CardChange | null => {
	const action = form.get('action');
	const value = form.get('value');
	if (action === 'status' && isCardStatus(value)) return { kind: 'status', status: value };
	if (action === 'round') {
		const round = Number(value);
		if (Number.isInteger(round) && round >= 1 && round <= 99) return { kind: 'round', round };
	}
	if (action === 'clearRound') return { kind: 'clearRound' };
	return null;
};

/**
 * Sets one card exactly (status and round), e.g. to undo a change. Returns the
 * statements, including the history entry, for the caller to batch.
 */
export const setCardStatements = async (
	db: Db,
	{
		id,
		year,
		status,
		printRound,
		by,
		source
	}: {
		id: string;
		year: number;
		status: CardStatus;
		printRound: number | null;
		by: string;
		source?: EventSource;
	}
): Promise<BatchItem<'sqlite'>[]> => {
	const from = (await cardStates(db, [id], year)).get(id) ?? PENDING;
	const upsert = db
		.insert(card)
		.values({ recipientId: id, year, status, printRound, updatedBy: by })
		.onConflictDoUpdate({
			target: [card.recipientId, card.year],
			set: { status, printRound, updatedBy: by, updatedAt: sql`(unixepoch())` }
		});
	const events = await cardEventStatements(db, {
		moves: [{ recipientId: id, from, to: { status, round: printRound } }],
		year,
		by,
		source
	});
	return [upsert, ...events];
};
