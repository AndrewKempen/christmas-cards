import { dev } from '$app/env';
import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import Anthropic from '@anthropic-ai/sdk';
import {
	IMAGE_TYPES,
	readWithClaude,
	readWithWorkersAi,
	type ImageType
} from '#lib/server/address-photo.js';
import type { RequestHandler } from './$types';

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Reads the addresses in an uploaded photo. Nothing is saved here; the page shows a review first.
 * Uses free Workers AI, or Claude when an ANTHROPIC_API_KEY secret is set.
 */
export const POST: RequestHandler = async ({ request }) => {
	const { ANTHROPIC_API_KEY: apiKey, AI: ai } = env as { ANTHROPIC_API_KEY?: string; AI?: Ai };
	if (!apiKey && !ai) {
		error(
			503,
			dev
				? 'Photo reading needs Cloudflare in local dev: run `pnpm dev:ai` (after `wrangler login`).'
				: 'Reading photos is not set up yet. Add the "ai" binding in wrangler.jsonc.'
		);
	}

	const form = await request.formData();
	const file = form.get('photo');
	if (!(file instanceof File) || file.size === 0) error(400, 'No photo was sent.');
	if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
		error(400, 'That file type isn’t supported. Use a JPEG, PNG or WebP photo.');
	}
	if (file.size > MAX_BYTES) error(413, 'That photo is too large. Try a smaller one.');
	const name = form.get('name');
	const photo = {
		image: new Uint8Array(await file.arrayBuffer()),
		mediaType: file.type as ImageType,
		recipientName: typeof name === 'string' ? name.slice(0, 200) : undefined
	};

	try {
		const result = apiKey
			? await readWithClaude(apiKey, photo)
			: await readWithWorkersAi(ai as Ai, photo);
		return json(result);
	} catch (e) {
		if (e instanceof Anthropic.AuthenticationError) {
			console.error('Anthropic API key rejected');
			error(503, 'The ANTHROPIC_API_KEY secret was rejected. Check it in Cloudflare.');
		}
		if (e instanceof Anthropic.RateLimitError) {
			error(429, 'Too many photos at once. Try again in a minute.');
		}
		const msg = e instanceof Error ? e.message : String(e);
		console.error('Reading address photo failed', msg);
		if (/neuron|daily|allocation/i.test(msg)) {
			error(429, 'Today’s free photo reading allowance is used up. Try again tomorrow.');
		}
		error(502, 'Couldn’t read the photo just now. Please try again.');
	}
};
