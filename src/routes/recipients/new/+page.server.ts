import { fail, redirect } from '@sveltejs/kit';
import { recipient } from '#lib/server/db/schema.js';
import { readRecipientForm, recipientRow } from '#lib/recipients.js';
import { allTags } from '#lib/server/tags.js';
import { updateCards, isCardStatus } from '#lib/server/cards.js';
import { seasonFor } from '#lib/season.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({ allTags: await allTags(locals.db) });

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const form = await request.formData();
		const { values, errors } = readRecipientForm(form);
		if (errors.length) return fail(400, { values, errors });

		const id = crypto.randomUUID();
		try {
			await locals.db
				.insert(recipient)
				.values({ id, ...recipientRow(values), updatedBy: locals.userEmail });
		} catch (e) {
			console.error('DBG', e instanceof Error ? e.stack : JSON.stringify(e));
			throw e;
		}

		const status = form.get('status');
		if (isCardStatus(status) && status !== 'pending') {
			await updateCards(locals.db, {
				ids: [id],
				year: seasonFor(),
				change: { kind: 'status', status },
				by: locals.userEmail
			});
		}
		redirect(303, '/?sort=recent');
	}
};
