import { and, asc, eq } from 'drizzle-orm';
import { card, recipient } from '#lib/server/db/schema.js';
import { seasonFor } from '#lib/season.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const season = seasonFor();
	const rows = await locals.db
		.select({
			id: recipient.id,
			envelopeName: recipient.envelopeName,
			address1: recipient.address1,
			address2: recipient.address2,
			city: recipient.city,
			state: recipient.state,
			zip: recipient.zip,
			country: recipient.country,
			status: card.status,
			printRound: card.printRound
		})
		.from(recipient)
		.leftJoin(card, and(eq(card.recipientId, recipient.id), eq(card.year, season)))
		.where(eq(recipient.archived, false))
		.orderBy(asc(recipient.lastName), asc(recipient.envelopeName));

	return {
		recipients: rows.map((r) => ({ ...r, status: r.status ?? 'pending' }))
	};
};
