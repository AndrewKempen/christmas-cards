import { dev } from '$app/env';
import { error, redirect } from '@sveltejs/kit';
import { authUrl, googleConfig, STATE_COOKIE } from '#lib/server/google.js';
import type { RequestHandler } from './$types';

/** Starts "Connect Google account": sends the browser to Google's consent screen. */
export const GET: RequestHandler = ({ url, cookies }) => {
	if (!googleConfig()) error(503, 'Google sign-in is not set up yet. See the README.');
	const state = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
	cookies.set(STATE_COOKIE, state, {
		path: '/settings/google',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		maxAge: 600
	});
	redirect(303, authUrl(url.origin, state), { external: true });
};
