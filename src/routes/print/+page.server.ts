import { fail } from '@sveltejs/kit';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { card, recipient, recipientEvent } from '#lib/server/db/schema.js';
import { updateCards } from '#lib/server/cards.js';
import { getPrintSettings } from '#lib/server/settings.js';
import { logPrinted, readPrintedForm } from '#lib/server/history.js';
import { seasonFor } from '#lib/season.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const season = seasonFor();
	const people = await locals.db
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
		.from(card)
		.innerJoin(recipient, eq(card.recipientId, recipient.id))
		.where(and(eq(card.year, season), isNotNull(card.printRound), eq(recipient.archived, false)))
		.orderBy(
			asc(card.printRound),
			asc(sql`json_extract(${recipient.people}, '$[0].last')`),
			asc(recipient.envelopeName)
		);

	// Who already had an envelope printed this season, so a failed one can be spotted.
	const printed = new Set(
		(
			await locals.db
				.select({ recipientId: recipientEvent.recipientId })
				.from(recipientEvent)
				.where(and(eq(recipientEvent.kind, 'printed'), eq(recipientEvent.year, season)))
		).map((e) => e.recipientId)
	);

	return {
		settings: await getPrintSettings(locals.db),
		people: people.map((p) => ({ ...p, printRound: p.printRound!, printed: printed.has(p.id) }))
	};
};

export const actions: Actions = {
	/** Notes in history that envelopes were printed. Doesn't touch rounds or status. */
	logPrinted: async ({ request, locals }) => {
		const { ids, single } = readPrintedForm(await request.formData());
		if (ids.length === 0) return fail(400, { message: 'Nobody to log.' });
		return { logged: await logPrinted(locals.db, { ids, single, by: locals.userEmail }) };
	},
	markMailed: async ({ request, locals }) => {
		const ids = (await request.formData())
			.getAll('id')
			.filter((v): v is string => typeof v === 'string' && v.length > 0);
		if (ids.length === 0) return fail(400, { message: 'Nobody to mark.' });
		await updateCards(locals.db, {
			ids,
			year: seasonFor(),
			change: { kind: 'status', status: 'mailed' },
			by: locals.userEmail
		});
		return { marked: ids.length };
	}
};
