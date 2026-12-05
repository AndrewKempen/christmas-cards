import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import Anthropic from '@anthropic-ai/sdk';
import { IMAGE_TYPES, readAddressesFromPhoto, type ImageType } from '#lib/server/address-photo.js';
import type { RequestHandler } from './$types';

const MAX_BYTES = 5 * 1024 * 1024; // Claude's per-image limit

/** Reads the addresses in an uploaded photo. Nothing is saved here; the page shows a review first. */
export const POST: RequestHandler = async ({ request }) => {
	const apiKey = (env as { ANTHROPIC_API_KEY?: string }).ANTHROPIC_API_KEY;
	if (!apiKey) {
		error(503, 'Reading photos is not set up yet. Add the ANTHROPIC_API_KEY secret (see README).');
	}

	const form = await request.formData();
	const photo = form.get('photo');
	if (!(photo instanceof File) || photo.size === 0) error(400, 'No photo was sent.');
	if (!(IMAGE_TYPES as readonly string[]).includes(photo.type)) {
		error(400, 'That file type isn’t supported. Use a JPEG, PNG or WebP photo.');
	}
	if (photo.size > MAX_BYTES) error(413, 'That photo is too large. Try a smaller one.');
	const name = form.get('name');

	try {
		const result = await readAddressesFromPhoto({
			apiKey,
			image: new Uint8Array(await photo.arrayBuffer()),
			mediaType: photo.type as ImageType,
			recipientName: typeof name === 'string' ? name.slice(0, 200) : undefined
		});
		return json(result);
	} catch (e) {
		if (e instanceof Anthropic.AuthenticationError) {
			console.error('Anthropic API key rejected');
			error(503, 'The ANTHROPIC_API_KEY secret was rejected. Check it in Cloudflare.');
		}
		if (e instanceof Anthropic.RateLimitError)
			error(429, 'Too many photos at once. Try again in a minute.');
		console.error('Reading address photo failed', e);
		error(502, 'Couldn’t read the photo just now. Please try again.');
	}
};
