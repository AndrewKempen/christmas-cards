import Anthropic from '@anthropic-ai/sdk';
import {
	ADDRESS_FIELDS,
	tidyAddress,
	type AddressField,
	type FoundAddress
} from '#lib/address-photo.js';

export const MODEL = 'claude-opus-5-5';
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

const field = { type: 'string' };
const schema = {
	type: 'object',
	additionalProperties: false,
	required: ['addresses', 'problem'],
	properties: {
		problem: {
			type: 'string',
			description:
				'Empty if at least one address was read. Otherwise a short plain-English reason, e.g. "The photo is too blurry to read".'
		},
		addresses: {
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['label', ...ADDRESS_FIELDS, 'unsure'],
				properties: {
					label: {
						type: 'string',
						description: 'Where it was, e.g. "Return address", "Delivery address", "Address"'
					},
					envelopeName: field,
					address1: field,
					address2: field,
					city: field,
					state: field,
					zip: field,
					country: field,
					unsure: { type: 'array', items: { type: 'string', enum: [...ADDRESS_FIELDS] } }
				}
			}
		}
	}
};

const system = `You read postal addresses from photos for a Christmas card list. The photo is usually an envelope or card someone received, a return address label, or a handwritten note.

List every complete or partial postal address you can see, best match first:
- If a recipient name is given, put the address belonging to that person or household first.
- Otherwise put the return address (sender, usually top left or on the back flap) first, because people photograph cards they received to update the sender's address.

For each address fill these fields exactly as written, fixing only obvious OCR noise:
- envelopeName: the person or household name on that address (e.g. "The Smith Family", "John & Jane Smith"). Empty if none.
- address1: street number and name, or PO Box.
- address2: apartment, unit, suite, etc. Empty if none.
- city, state, zip.
- state: the two-letter USPS code for US addresses (e.g. "CA").
- zip: include ZIP+4 if shown.
- country: empty for US addresses; otherwise the country name.
Never guess a value that isn't in the photo. Put field names you could not read with confidence in "unsure".
If you can't read any address, return an empty list and explain why in "problem".`;

type Result = { addresses: FoundAddress[]; problem: string };

/** Base64 without Node's Buffer (Workers don't have it unless nodejs_compat is on). */
const toBase64 = (bytes: Uint8Array) => {
	let bin = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(bin);
};

export const readAddressesFromPhoto = async (opts: {
	apiKey: string;
	image: Uint8Array;
	mediaType: ImageType;
	recipientName?: string;
}): Promise<Result> => {
	const client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 1, timeout: 60_000 });
	const hint = opts.recipientName
		? `Recipient we're updating: ${opts.recipientName}`
		: 'This is for a new recipient.';

	const response = await client.beta.messages.create({
		model: MODEL,
		max_tokens: 4000,
		betas: ['server-side-fallback-2026-07-01'],
		fallbacks: 'default',
		output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
		system,
		messages: [
			{
				role: 'user',
				content: [
					{
						type: 'image',
						source: { type: 'base64', media_type: opts.mediaType, data: toBase64(opts.image) }
					},
					{ type: 'text', text: `${hint}\nRead the addresses in this photo.` }
				]
			}
		]
	});

	if (response.stop_reason === 'refusal') {
		return { addresses: [], problem: "Couldn't read this photo. Try another one." };
	}
	const text = response.content.find((b) => b.type === 'text');
	if (!text || text.type !== 'text') throw new Error('No answer from the model');
	const parsed = JSON.parse(text.text) as {
		addresses: (Record<AddressField, string> & { label: string; unsure: AddressField[] })[];
		problem: string;
	};

	const addresses = parsed.addresses
		.map((a) => ({
			...tidyAddress(a),
			label: String(a.label || 'Address').slice(0, 60),
			unsure: (a.unsure ?? []).filter((f) => (ADDRESS_FIELDS as readonly string[]).includes(f))
		}))
		.filter((a) => a.address1 || a.city || a.zip);
	return {
		addresses,
		problem: addresses.length ? '' : parsed.problem || "Couldn't find an address in this photo."
	};
};
