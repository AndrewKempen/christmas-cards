import { dev } from '$app/env';
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/db/index.js';
import { verifyAccessRequest } from '#lib/server/access.js';

export const handle: Handle = async ({ event, resolve }) => {
	if (!env.DB) error(500, 'The D1 database binding "DB" is missing. Check wrangler.jsonc.');

	if (dev) {
		event.locals.userEmail = 'dev@localhost';
	} else {
		// Fail closed: without Access settings we can't tell who is asking.
		if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
			error(503, 'Sign-in is not set up yet. Set ACCESS_TEAM_DOMAIN and ACCESS_AUD (see README).');
		}
		const email = await verifyAccessRequest(event.request, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
		if (!email) error(403, 'Please sign in through Cloudflare Access.');
		event.locals.userEmail = email;
	}

	event.locals.db = getDb(env.DB);
	return resolve(event);
};
