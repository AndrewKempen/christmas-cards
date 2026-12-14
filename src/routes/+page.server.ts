import { fail } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import { card, recipient } from '#lib/server/db/schema.js';
import { readCardChange, updateCards } from '#lib/server/cards.js';
import { readTagChange, updateTags } from '#lib/server/tags.js';
import { parsePeople } from '#lib/people.js';
import { seasonFor } from '#lib/season.js';
import { parseTags } from '#lib/tags.js';
import type { ListRecipient } from '#lib/list.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const season = seasonFor();
	const rows = await locals.db
		.select({
			id: recipient.id,
			envelopeName: recipient.envelopeName,
			people: recipient.people,
			address1: recipient.address1,
			address2: recipient.address2,
			city: recipient.city,
			state: recipient.state,
			zip: recipient.zip,
			country: recipient.country,
			status: card.status,
			printRound: card.printRound,
			tags: recipient.tags,
			updatedAt: sql<number>`max(${recipient.updatedAt}, coalesce(${card.updatedAt}, 0))`
		})
		.from(recipient)
		.leftJoin(card, and(eq(card.recipientId, recipient.id), eq(card.year, season)))
		.where(eq(recipient.archived, false));

	const recipients: ListRecipient[] = rows.map((r) => ({
		...r,
		status: r.status ?? 'pending',
		people: parsePeople(r.people),
		tags: parseTags(r.tags)
	}));
	return { recipients };
};

export const actions: Actions = {
	/** Changes status or print round for one or more people (quick change and bulk bar). */
	cards: async ({ request, locals }) => {
		const form = await request.formData();
		const ids = form
			.getAll('id')
			.filter((v): v is string => typeof v === 'string' && v.length > 0)
			.slice(0, 1000);
		const change = readCardChange(form);
		if (!change || ids.length === 0) return fail(400, { message: 'Nothing to change.' });

		await updateCards(locals.db, { ids, year: seasonFor(), change, by: locals.userEmail });
		return { updated: ids.length };
	},
	/** Adds or removes a tag for the selected people (bulk bar). */
	tags: async ({ request, locals }) => {
		const form = await request.formData();
		const ids = form
			.getAll('id')
			.filter((v): v is string => typeof v === 'string' && v.length > 0)
			.slice(0, 1000);
		const change = readTagChange(form);
		if (!change || ids.length === 0) return fail(400, { message: 'Nothing to change.' });

		await updateTags(locals.db, { ids, change, by: locals.userEmail });
		return { updated: ids.length };
	}
};
