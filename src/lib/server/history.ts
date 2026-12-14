import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.js';
import { card, recipientEvent } from './db/schema.js';
import {
	COALESCE_SECONDS,
	isReprint,
	readDetail,
	sameCard,
	undoesCard,
	type CardState,
	type EventDetail,
	type EventSource
} from '#lib/history.js';
import { seasonFor } from '#lib/season.js';

type Stored<D extends EventDetail> = Omit<D, 'kind'>;

/** An insert for one event. Batch it with the change it records so they land together. */
export const eventInsert = (
	db: Db,
	{
		recipientId,
		by,
		detail,
		year = seasonFor()
	}: { recipientId: string; by: string | null; detail: EventDetail; year?: number }
) => {
	const { kind, ...rest } = detail;
	return db.insert(recipientEvent).values({
		recipientId,
		year,
		by,
		kind,
		detail: JSON.stringify(rest satisfies Stored<EventDetail>)
	});
};

export type CardMove = { recipientId: string; from: CardState; to: CardState };

/**
 * Statements that record card changes for one year. A quick undo of the same
 * person's previous change removes that change from the history instead of adding
 * another line.
 */
export const cardEventStatements = async (
	db: Db,
	{
		moves,
		year,
		by,
		source
	}: { moves: CardMove[]; year: number; by: string | null; source?: EventSource }
): Promise<BatchItem<'sqlite'>[]> => {
	const real = moves.filter((m) => !sameCard(m.from, m.to));
	if (real.length === 0) return [];

	// Recent card events for this season are few, so read them all rather than
	// binding every id (D1 limits bound parameters).
	const wanted = new Set(real.map((m) => m.recipientId));
	const recent = (
		await db
			.select()
			.from(recipientEvent)
			.where(
				and(
					eq(recipientEvent.kind, 'card'),
					eq(recipientEvent.year, year),
					gt(recipientEvent.at, sql`(unixepoch() - ${COALESCE_SECONDS})`)
				)
			)
			.orderBy(desc(recipientEvent.at), desc(recipientEvent.id))
	).filter((e) => wanted.has(e.recipientId));
	const latest = new Map<string, (typeof recent)[number]>();
	for (const e of recent) if (!latest.has(e.recipientId)) latest.set(e.recipientId, e);

	const now = new Date();
	const statements: BatchItem<'sqlite'>[] = [];
	for (const m of real) {
		const prev = latest.get(m.recipientId);
		const prevDetail = prev ? readDetail('card', prev.detail) : undefined;
		if (
			prev &&
			prevDetail?.kind === 'card' &&
			undoesCard({ ...prevDetail, by: prev.by, at: prev.at }, { ...m, by, at: now })
		) {
			statements.push(db.delete(recipientEvent).where(eq(recipientEvent.id, prev.id)));
		} else {
			statements.push(
				eventInsert(db, {
					recipientId: m.recipientId,
					by,
					year,
					detail: { kind: 'card', from: m.from, to: m.to, ...(source ? { source } : {}) }
				})
			);
		}
	}
	return statements;
};

/** Every event for one person, oldest first. */
export const eventsFor = (db: Db, recipientId: string) =>
	db
		.select()
		.from(recipientEvent)
		.where(eq(recipientEvent.recipientId, recipientId))
		.orderBy(recipientEvent.at, recipientEvent.id);

/**
 * Moves the history of duplicate entries onto the one being kept, and notes the merge.
 * For use when two entries for the same person are combined.
 */
export const mergeHistoryStatements = (
	db: Db,
	{
		keepId,
		duplicates,
		by
	}: { keepId: string; duplicates: { id: string; envelopeName: string }[]; by: string | null }
): BatchItem<'sqlite'>[] =>
	duplicates.length === 0
		? []
		: [
				db
					.update(recipientEvent)
					.set({ recipientId: keepId })
					.where(
						inArray(
							recipientEvent.recipientId,
							duplicates.map((d) => d.id)
						)
					),
				...duplicates.map((d) =>
					eventInsert(db, {
						recipientId: keepId,
						by,
						detail: { kind: 'merged', name: d.envelopeName }
					})
				)
			];

/**
 * Logs that envelopes were printed for these people. Leaves their card (status and
 * print round) alone: a reprint doesn't move anyone. Returns how many were logged.
 */
export const logPrinted = async (
	db: Db,
	{
		ids,
		by,
		single,
		year = seasonFor()
	}: { ids: string[]; by: string | null; single: boolean; year?: number }
): Promise<number> => {
	const wanted = new Set(ids);
	if (wanted.size === 0) return 0;
	// A season has ~100 cards and few print events, so read them all rather than
	// binding every id (D1 limits bound parameters).
	const [cards, printed] = await Promise.all([
		db
			.select({ recipientId: card.recipientId, status: card.status, round: card.printRound })
			.from(card)
			.where(eq(card.year, year)),
		db
			.select({ recipientId: recipientEvent.recipientId })
			.from(recipientEvent)
			.where(and(eq(recipientEvent.kind, 'printed'), eq(recipientEvent.year, year)))
	]);
	const cardOf = new Map(
		cards.filter((c) => wanted.has(c.recipientId)).map((c) => [c.recipientId, c])
	);
	const printedBefore = new Set(printed.map((e) => e.recipientId));
	const statements: BatchItem<'sqlite'>[] = [...wanted].map((recipientId) => {
		const c = cardOf.get(recipientId);
		return eventInsert(db, {
			recipientId,
			by,
			year,
			detail: {
				kind: 'printed',
				reprint: isReprint(printedBefore.has(recipientId), c?.status),
				single,
				round: c?.round ?? null
			}
		});
	});
	// D1 batches are fine at this size (a round is at most ~100 envelopes).
	await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
	return statements.length;
};

/** Reads the ids posted to a print-log action. */
export const readPrintedForm = (data: FormData) => ({
	ids: data.getAll('id').filter((v): v is string => typeof v === 'string' && v.length > 0),
	single: data.get('single') === '1'
});

/** Whether an envelope was already printed for this person this season. */
export const printedThisSeason = async (db: Db, recipientId: string, year = seasonFor()) =>
	(
		await db
			.select({ id: recipientEvent.id })
			.from(recipientEvent)
			.where(
				and(
					eq(recipientEvent.recipientId, recipientId),
					eq(recipientEvent.kind, 'printed'),
					eq(recipientEvent.year, year)
				)
			)
			.limit(1)
	).length > 0;
