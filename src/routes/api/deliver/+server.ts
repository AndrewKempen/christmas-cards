import { error, json } from '@sveltejs/kit';
import { and, eq, gt, sql } from 'drizzle-orm';
import { parseOp, splitName } from '#lib/deliver.js';
import { serialisePeople } from '#lib/people.js';
import { isCardStatus, setCardStatements } from '#lib/server/cards.js';
import { eventInsert } from '#lib/server/history.js';
import { recipient } from '#lib/server/db/schema.js';
import { seasonFor } from '#lib/season.js';
import { serialiseTags } from '#lib/tags.js';
import type { RequestHandler } from './$types';

/**
 * Saves one change from the hand-out page. Every change can be sent again safely,
 * because the page retries when the signal drops.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!request.headers.get('content-type')?.includes('application/json')) error(415);
	const op = parseOp(await request.json().catch(() => null), isCardStatus);
	if (!op) error(400, 'That change didn’t make sense.');

	const db = locals.db;
	const year = seasonFor();
	const by = locals.userEmail;

	if (op.kind === 'set') {
		const exists = await db
			.select({ id: recipient.id })
			.from(recipient)
			.where(eq(recipient.id, op.id))
			.get();
		if (!exists) error(404, 'That person is no longer in the list.');
		const [first, ...rest] = await setCardStatements(db, {
			id: op.id,
			year,
			status: op.status,
			printRound: op.printRound,
			by,
			source: 'hand-out'
		});
		await db.batch([first, ...rest]);
	} else if (op.kind === 'add') {
		// A retried add finds the person already there and changes nothing.
		const exists = await db
			.select({ id: recipient.id })
			.from(recipient)
			.where(eq(recipient.id, op.id))
			.get();
		await db.batch([
			db
				.insert(recipient)
				.values({
					id: op.id,
					envelopeName: op.name,
					people: serialisePeople(splitName(op.name)),
					tags: serialiseTags(op.tags ?? []),
					updatedBy: by
				})
				.onConflictDoNothing(),
			...(exists
				? []
				: [
						eventInsert(db, {
							recipientId: op.id,
							by,
							detail: { kind: 'created', source: 'hand-out' }
						})
					]),
			...(await setCardStatements(db, {
				id: op.id,
				year,
				status: 'hand_delivered',
				printRound: null,
				by,
				source: 'hand-out'
			}))
		]);
	} else {
		// Undo of a quick add. Only ever removes someone just added without an address,
		// so a stray request can't delete a real entry. Their card row goes with them (cascade).
		await db
			.delete(recipient)
			.where(
				and(
					eq(recipient.id, op.id),
					eq(recipient.address1, ''),
					gt(recipient.createdAt, sql`(unixepoch() - 86400)`)
				)
			);
	}
	return json({ ok: true });
};
