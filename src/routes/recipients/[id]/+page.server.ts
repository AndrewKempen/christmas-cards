import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { card, recipient } from '#lib/server/db/schema.js';
import { readRecipientForm, recipientRow } from '#lib/recipients.js';
import { allTags } from '#lib/server/tags.js';
import { parseTags } from '#lib/tags.js';
import { readAddressForm } from '#lib/address-photo.js';
import { readCardChange, updateCards } from '#lib/server/cards.js';
import { seasonFor } from '#lib/season.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const season = seasonFor();
	const [person] = await locals.db.select().from(recipient).where(eq(recipient.id, params.id));
	if (!person) error(404, 'That person is no longer in the list.');

	const history = await locals.db
		.select()
		.from(card)
		.where(eq(card.recipientId, params.id))
		.orderBy(card.year);
	const thisYear = history.find((c) => c.year === season);

	return {
		person: { ...person, tags: parseTags(person.tags) },
		allTags: await allTags(locals.db),
		status: thisYear?.status ?? 'pending',
		printRound: thisYear?.printRound ?? null,
		history: history.filter((c) => c.year !== season).reverse()
	};
};

export const actions: Actions = {
	save: async ({ request, locals, params }) => {
		const { values, errors } = readRecipientForm(await request.formData());
		if (errors.length) return fail(400, { values, errors });
		await locals.db
			.update(recipient)
			.set({ ...recipientRow(values), updatedBy: locals.userEmail })
			.where(eq(recipient.id, params.id));
		redirect(303, '/');
	},
	/** Saves only the address fields the person ticked after reading a photo. */
	applyAddress: async ({ request, locals, params }) => {
		const [person] = await locals.db
			.select({ country: recipient.country })
			.from(recipient)
			.where(eq(recipient.id, params.id));
		if (!person) error(404, 'That person is no longer in the list.');
		const changes = readAddressForm(await request.formData(), person.country);
		if (!Object.keys(changes).length) return fail(400, { errors: ['Nothing to change.'] });
		await locals.db
			.update(recipient)
			.set({ ...changes, updatedBy: locals.userEmail })
			.where(eq(recipient.id, params.id));
		return { saved: true };
	},
	cards: async ({ request, locals, params }) => {
		const change = readCardChange(await request.formData());
		if (!change) return fail(400, { errors: ['Nothing to change.'] });
		await updateCards(locals.db, {
			ids: [params.id],
			year: seasonFor(),
			change,
			by: locals.userEmail
		});
		return { saved: true };
	},
	archive: async ({ request, locals, params }) => {
		const archived = (await request.formData()).get('archived') === '1';
		await locals.db
			.update(recipient)
			.set({ archived, updatedBy: locals.userEmail })
			.where(and(eq(recipient.id, params.id)));
		if (archived) redirect(303, '/');
		return { saved: true };
	}
};
