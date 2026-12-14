import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { card, recipient } from '#lib/server/db/schema.js';
import { readRecipientForm, recipientRow } from '#lib/recipients.js';
import { allTags } from '#lib/server/tags.js';
import { parsePeople } from '#lib/people.js';
import { parseTags } from '#lib/tags.js';
import { readAddressForm } from '#lib/address-photo.js';
import { readCardChange, updateCards } from '#lib/server/cards.js';
import { seasonFor } from '#lib/season.js';
import { eventInsert, eventsFor, logPrinted, printedThisSeason } from '#lib/server/history.js';
import { getPrintSettings } from '#lib/server/settings.js';
import { diffRecipient, readDetail } from '#lib/history.js';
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
	const events = (await eventsFor(locals.db, params.id)).map((e) => ({
		id: e.id,
		year: e.year,
		at: e.at.getTime(),
		by: e.by,
		detail: readDetail(e.kind, e.detail)
	}));

	return {
		person: { ...person, people: parsePeople(person.people), tags: parseTags(person.tags) },
		allTags: await allTags(locals.db),
		status: thisYear?.status ?? 'pending',
		printRound: thisYear?.printRound ?? null,
		history: history.filter((c) => c.year !== season).reverse(),
		events,
		settings: await getPrintSettings(locals.db),
		printed: await printedThisSeason(locals.db, params.id, season)
	};
};

export const actions: Actions = {
	save: async ({ request, locals, params }) => {
		const { values, errors } = readRecipientForm(await request.formData());
		if (errors.length) return fail(400, { values, errors });
		const [before] = await locals.db.select().from(recipient).where(eq(recipient.id, params.id));
		if (!before) error(404, 'That person is no longer in the list.');
		const changes = diffRecipient(
			{ ...before, people: parsePeople(before.people), tags: parseTags(before.tags) },
			values
		);
		await locals.db.batch([
			locals.db
				.update(recipient)
				.set({ ...recipientRow(values), updatedBy: locals.userEmail })
				.where(eq(recipient.id, params.id)),
			...(changes
				? [
						eventInsert(locals.db, {
							recipientId: params.id,
							by: locals.userEmail,
							detail: { kind: 'changed', source: 'app', changes }
						})
					]
				: [])
		]);
		redirect(303, '/');
	},
	/** Saves only the address fields the person ticked after reading a photo. */
	applyAddress: async ({ request, locals, params }) => {
		const [person] = await locals.db.select().from(recipient).where(eq(recipient.id, params.id));
		if (!person) error(404, 'That person is no longer in the list.');
		const changes = readAddressForm(await request.formData(), person.country);
		if (!Object.keys(changes).length) return fail(400, { errors: ['Nothing to change.'] });
		const diff = diffRecipient(person, changes);
		await locals.db.batch([
			locals.db
				.update(recipient)
				.set({ ...changes, updatedBy: locals.userEmail })
				.where(eq(recipient.id, params.id)),
			...(diff
				? [
						eventInsert(locals.db, {
							recipientId: params.id,
							by: locals.userEmail,
							detail: { kind: 'changed', source: 'photo', changes: diff }
						})
					]
				: [])
		]);
		return { saved: true };
	},
	/** Notes a one-off print in history. Leaves the card's round and status alone. */
	logPrinted: async ({ locals, params }) => {
		await logPrinted(locals.db, { ids: [params.id], single: true, by: locals.userEmail });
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
		const [person] = await locals.db
			.select({ archived: recipient.archived })
			.from(recipient)
			.where(eq(recipient.id, params.id));
		if (!person) error(404, 'That person is no longer in the list.');
		if (person.archived !== archived) {
			await locals.db.batch([
				locals.db
					.update(recipient)
					.set({ archived, updatedBy: locals.userEmail })
					.where(eq(recipient.id, params.id)),
				eventInsert(locals.db, {
					recipientId: params.id,
					by: locals.userEmail,
					detail: { kind: archived ? 'archived' : 'restored' }
				})
			]);
		}
		if (archived) redirect(303, '/');
		return { saved: true };
	}
};
