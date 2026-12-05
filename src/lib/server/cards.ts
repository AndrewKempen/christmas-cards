import { sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.js';
import { card, cardStatuses, type CardStatus } from './db/schema.js';

/** Statuses where a print round doesn't make sense, so it's cleared. */
const CLEARS_ROUND: CardStatus[] = ['pending', 'hand_delivered', 'skipped'];

export const isCardStatus = (v: unknown): v is CardStatus =>
	typeof v === 'string' && (cardStatuses as readonly string[]).includes(v);

export type CardChange =
	| { kind: 'status'; status: CardStatus }
	/** Put people in a print round, which also marks them "to mail". */
	| { kind: 'round'; round: number }
	| { kind: 'clearRound' };

export const updateCards = async (
	db: Db,
	{ ids, year, change, by }: { ids: string[]; year: number; change: CardChange; by: string }
) => {
	if (ids.length === 0) return;
	const now = sql`(unixepoch())`;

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

/** Sets one card exactly (status and round), e.g. to undo a change. */
export const setCard = (
	db: Db,
	{
		id,
		year,
		status,
		printRound,
		by
	}: { id: string; year: number; status: CardStatus; printRound: number | null; by: string }
) =>
	db
		.insert(card)
		.values({ recipientId: id, year, status, printRound, updatedBy: by })
		.onConflictDoUpdate({
			target: [card.recipientId, card.year],
			set: { status, printRound, updatedBy: by, updatedAt: sql`(unixepoch())` }
		});
