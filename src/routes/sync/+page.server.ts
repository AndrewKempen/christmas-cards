import { fail } from '@sveltejs/kit';
import { googleLink } from '#lib/server/db/schema.js';
import { disconnectAccount, getAccount, googleConfig, GoogleError } from '#lib/server/google.js';
import { applySync, loadSync } from '#lib/server/google-sync.js';
import { readChoices } from '#lib/google-sync.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const configured = !!googleConfig();
	const account = configured ? await getAccount(locals.db) : null;
	const base = {
		configured,
		redirectUri: `${url.origin}/settings/google/callback`,
		connectError: url.searchParams.get('error'),
		account: account && {
			email: account.email,
			lastSyncedAt: account.lastSyncedAt
		}
	};
	if (!account) return { ...base, sync: null, syncError: null };

	try {
		const { plan, contactCount } = await loadSync(locals.db);
		return {
			...base,
			sync: { ...plan, contactCount },
			syncError: null
		};
	} catch (e) {
		if (!(e instanceof GoogleError)) throw e;
		return { ...base, sync: null, syncError: { message: e.message, reconnect: e.reconnect } };
	}
};

export const actions: Actions = {
	apply: async ({ request, locals }) => {
		let raw: unknown;
		try {
			const value = (await request.formData()).get('choices');
			raw = JSON.parse(typeof value === 'string' ? value : '[]');
		} catch {
			return fail(400, { message: 'Could not read your choices.' });
		}
		const choices = readChoices(raw);
		if (!choices.length) return fail(400, { message: 'Nothing was chosen.' });
		try {
			return { applied: await applySync(locals.db, choices, locals.userEmail) };
		} catch (e) {
			if (e instanceof GoogleError) return fail(502, { message: e.message });
			throw e;
		}
	},

	disconnect: async ({ locals }) => {
		await disconnectAccount(locals.db);
		await locals.db.delete(googleLink);
		return { disconnected: true };
	}
};
