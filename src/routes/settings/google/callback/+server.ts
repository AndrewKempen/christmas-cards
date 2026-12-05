import { redirect } from '@sveltejs/kit';
import { googleLink } from '#lib/server/db/schema.js';
import { connectAccount, GoogleError, STATE_COOKIE } from '#lib/server/google.js';
import type { RequestHandler } from './$types';

const back = (message: string) => redirect(303, `/sync?error=${encodeURIComponent(message)}`);

/** Google sends the browser back here after the consent screen. */
export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const expected = cookies.get(STATE_COOKIE);
	cookies.delete(STATE_COOKIE, { path: '/settings/google' });

	const problem = url.searchParams.get('error');
	if (problem) back(problem === 'access_denied' ? 'Google access was not granted.' : problem);
	const code = url.searchParams.get('code');
	if (!code || !expected || url.searchParams.get('state') !== expected) {
		back('That sign-in link expired. Please try connecting again.');
	}

	try {
		const { changedAccount } = await connectAccount(locals.db, url.origin, code!, locals.userEmail);
		// Links point at contacts in the old account; start matching afresh.
		if (changedAccount) await locals.db.delete(googleLink);
	} catch (e) {
		if (e instanceof GoogleError) back(e.message);
		throw e;
	}
	redirect(303, '/sync');
};
