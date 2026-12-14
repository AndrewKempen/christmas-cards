import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.js';
import { recipientEvent } from './db/schema.js';
import {
	COALESCE_SECONDS,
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
