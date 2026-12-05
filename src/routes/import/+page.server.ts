import { fail } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { card, recipient } from '#lib/server/db/schema.js';
import {
	checkRecipient,
	matchKey,
	normaliseZip,
	type ImportedRecipient
} from '#lib/import/spreadsheet.js';
import type { Actions, PageServerLoad } from './$types';

const FIELDS = [
	'firstName',
	'lastName',
	'envelopeName',
	'address1',
	'address2',
	'city',
	'state',
	'zip',
	'country',
	'email',
	'phone'
] as const satisfies readonly (keyof ImportedRecipient)[];

const MAX_ROWS = 2000;

export const load: PageServerLoad = async ({ locals }) => {
	const existing = await locals.db
		.select({ envelopeName: recipient.envelopeName, address1: recipient.address1 })
		.from(recipient);
	return { existingKeys: existing.map(matchKey) };
};

type IncomingRow = { recipient: ImportedRecipient; printRound: number | null };

const clean = (value: unknown): IncomingRow | null => {
	if (!value || typeof value !== 'object') return null;
	const v = value as Record<string, unknown>;
	const r = (v.recipient ?? {}) as Record<string, unknown>;
	const out = {} as ImportedRecipient;
	for (const f of FIELDS) out[f] = typeof r[f] === 'string' ? r[f].trim().slice(0, 300) : '';
	out.zip = normaliseZip(out.zip, out.country);
	const round = v.printRound;
	return {
		recipient: out,
		printRound: typeof round === 'number' && Number.isInteger(round) && round > 0 ? round : null
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const form = await request.formData();
		let parsed: unknown;
		try {
			parsed = JSON.parse((form.get('rows') as string | null) ?? '[]');
		} catch {
			return fail(400, { message: 'Could not read the rows to import.' });
		}
		if (!Array.isArray(parsed) || parsed.length === 0) {
			return fail(400, { message: 'There is nothing to import.' });
		}
		if (parsed.length > MAX_ROWS) {
			return fail(400, { message: `That's more than ${MAX_ROWS} rows. Please split the file.` });
		}

		const roundYearRaw = (form.get('roundYear') as string | null) ?? '';
		const roundYear = /^\d{4}$/.test(roundYearRaw) ? Number(roundYearRaw) : null;

		const rows = parsed.map(clean).filter((r): r is IncomingRow => r !== null);
		const valid = rows.filter((r) => checkRecipient(r.recipient).errors.length === 0);

		const existing = await locals.db.select().from(recipient);
		const byKey = new Map(existing.map((r) => [matchKey(r), r.id]));

		const by = locals.userEmail;
		const statements: BatchItem<'sqlite'>[] = [];
		let created = 0;
		let updated = 0;
		let rounds = 0;

		for (const row of valid) {
			const key = matchKey(row.recipient);
			let id = byKey.get(key);
			if (id) {
				// Only overwrite fields the spreadsheet actually has a value for,
				// so edits made in the app aren't wiped by blanks in an old sheet.
				const changes: Partial<ImportedRecipient> = {};
				for (const f of FIELDS) if (row.recipient[f]) changes[f] = row.recipient[f];
				statements.push(
					locals.db
						.update(recipient)
						.set({ ...changes, updatedBy: by })
						.where(eq(recipient.id, id))
				);
				updated++;
			} else {
				id = crypto.randomUUID();
				byKey.set(key, id);
				statements.push(
					locals.db.insert(recipient).values({ id, ...row.recipient, updatedBy: by })
				);
				created++;
			}

			if (roundYear && row.printRound) {
				statements.push(
					locals.db
						.insert(card)
						.values({
							recipientId: id,
							year: roundYear,
							status: 'mailed',
							printRound: row.printRound,
							updatedBy: by
						})
						.onConflictDoUpdate({
							target: [card.recipientId, card.year],
							set: {
								status: 'mailed',
								printRound: row.printRound,
								updatedBy: by,
								updatedAt: sql`(unixepoch())`
							}
						})
				);
				rounds++;
			}
		}

		if (statements.length > 0) {
			await locals.db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
		}

		return {
			success: true,
			created,
			updated,
			rounds,
			roundYear,
			skipped: parsed.length - valid.length
		};
	}
};
