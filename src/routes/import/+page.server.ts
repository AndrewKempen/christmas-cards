import { fail } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { card, recipient } from '#lib/server/db/schema.js';
import {
	checkRecipient,
	findExisting,
	type ExistingPerson,
	normaliseZip,
	type ImportedRecipient,
	importedPeople
} from '#lib/import/spreadsheet.js';
import { normalisePeople, parsePeople, serialisePeople } from '#lib/people.js';
import { diffRecipient, type CardState } from '#lib/history.js';
import { cardStates } from '#lib/server/cards.js';
import { cardEventStatements, eventInsert, type CardMove } from '#lib/server/history.js';
import { mergeTags, normaliseTags, parseTags, serialiseTags } from '#lib/tags.js';
import type { Actions, PageServerLoad } from './$types';

const FIELDS = [
	'envelopeName',
	'address1',
	'address2',
	'city',
	'state',
	'zip',
	'country',
	'email',
	'phone'
] as const satisfies readonly Exclude<keyof ImportedRecipient, 'people'>[];

const MAX_ROWS = 2000;

export const load: PageServerLoad = async ({ locals }) => {
	const rows = await locals.db
		.select({
			id: recipient.id,
			envelopeName: recipient.envelopeName,
			address1: recipient.address1,
			people: recipient.people
		})
		.from(recipient);
	const existing: ExistingPerson[] = rows.map((r) => ({ ...r, people: parsePeople(r.people) }));
	return { existing };
};

type IncomingRow = {
	recipient: ImportedRecipient;
	printRound: number | null;
	handDelivered: boolean;
	tags: string[];
};

const clean = (value: unknown): IncomingRow | null => {
	if (!value || typeof value !== 'object') return null;
	const v = value as Record<string, unknown>;
	const r = (v.recipient ?? {}) as Record<string, unknown>;
	const out = {
		people: normalisePeople(Array.isArray(r.people) ? r.people.slice(0, 1) : [])
	} as ImportedRecipient;
	for (const f of FIELDS) out[f] = typeof r[f] === 'string' ? r[f].trim().slice(0, 300) : '';
	out.zip = normaliseZip(out.zip, out.country);
	const round = v.printRound;
	return {
		recipient: out,
		printRound: typeof round === 'number' && Number.isInteger(round) && round > 0 ? round : null,
		handDelivered: v.handDelivered === true,
		tags: Array.isArray(v.tags) ? normaliseTags(v.tags) : []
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
		// Re-importing to fill in a new column shouldn't add people who were renamed in the app.
		const onlyExisting = form.get('onlyExisting') === '1';

		const rows = parsed.map(clean).filter((r): r is IncomingRow => r !== null);
		const valid = rows.filter((r) => checkRecipient(r.recipient).errors.length === 0);

		const existing = await locals.db.select().from(recipient);
		const people: ExistingPerson[] = existing.map((r) => ({ ...r, people: parsePeople(r.people) }));
		const peopleById = new Map(people.map((p) => [p.id, p.people]));
		const byId = new Map(existing.map((r) => [r.id, r]));
		const cardsBefore = roundYear
			? await cardStates(
					locals.db,
					existing.map((r) => r.id),
					roundYear
				)
			: new Map<string, CardState>();
		const moves: CardMove[] = [];
		// Tags are added to what's there, never removed, so tags set in the app survive.
		const tagsById = new Map(existing.map((r) => [r.id, parseTags(r.tags)]));

		const by = locals.userEmail;
		const statements: BatchItem<'sqlite'>[] = [];
		let created = 0;
		let updated = 0;
		let rounds = 0;
		let handed = 0;
		let tagged = 0;
		let notFound = 0;

		for (const row of valid) {
			let id = findExisting(people, row.recipient)?.id;
			if (id) {
				// Only overwrite fields the spreadsheet actually has a value for,
				// so edits made in the app aren't wiped by blanks in an old sheet.
				const changes: Partial<Omit<ImportedRecipient, 'people'>> & {
					tags?: string;
					people?: string;
				} = {};
				for (const f of FIELDS) if (row.recipient[f]) changes[f] = row.recipient[f];
				const newPeople = importedPeople(peopleById.get(id) ?? [], row.recipient.people);
				if (newPeople) {
					peopleById.set(id, newPeople);
					changes.people = serialisePeople(newPeople);
				}
				if (row.tags.length) {
					const before = tagsById.get(id) ?? [];
					const after = mergeTags(before, row.tags);
					tagsById.set(id, after);
					changes.tags = serialiseTags(after);
					if (after.length !== before.length) tagged++;
				}
				statements.push(
					locals.db
						.update(recipient)
						.set({ ...changes, updatedBy: by })
						.where(eq(recipient.id, id))
				);
				const old = byId.get(id);
				const diff = old
					? diffRecipient(
							{ ...old, people: parsePeople(old.people), tags: parseTags(old.tags) },
							{
								...changes,
								...(changes.tags ? { tags: parseTags(changes.tags) } : {}),
								...(newPeople ? { people: newPeople } : {})
							}
						)
					: null;
				if (diff) {
					statements.push(
						eventInsert(locals.db, {
							recipientId: id,
							by,
							detail: { kind: 'changed', source: 'import', changes: diff }
						})
					);
				}
				updated++;
			} else if (onlyExisting) {
				notFound++;
				continue;
			} else {
				id = crypto.randomUUID();
				people.push({ id, ...row.recipient });
				peopleById.set(id, row.recipient.people);
				tagsById.set(id, row.tags);
				statements.push(
					locals.db.insert(recipient).values({
						id,
						...row.recipient,
						people: serialisePeople(row.recipient.people),
						tags: serialiseTags(row.tags),
						updatedBy: by
					}),
					eventInsert(locals.db, {
						recipientId: id,
						by,
						detail: { kind: 'created', source: 'import' }
					})
				);
				created++;
				if (row.tags.length) tagged++;
			}

			const status = row.handDelivered ? 'hand_delivered' : row.printRound ? 'mailed' : null;
			if (roundYear && status) {
				statements.push(
					locals.db
						.insert(card)
						.values({
							recipientId: id,
							year: roundYear,
							status,
							printRound: row.printRound,
							updatedBy: by
						})
						.onConflictDoUpdate({
							target: [card.recipientId, card.year],
							set: {
								status,
								printRound: row.printRound,
								updatedBy: by,
								updatedAt: sql`(unixepoch())`
							}
						})
				);
				moves.push({
					recipientId: id,
					from: cardsBefore.get(id) ?? { status: 'pending', round: null },
					to: { status, round: row.printRound }
				});
				if (row.handDelivered) handed++;
				else rounds++;
			}
		}
		if (roundYear && moves.length) {
			statements.push(
				...(await cardEventStatements(locals.db, {
					moves,
					year: roundYear,
					by,
					source: 'import'
				}))
			);
		}

		if (statements.length > 0) {
			await locals.db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
		}

		return {
			success: true,
			created,
			updated,
			rounds,
			handed,
			roundYear,
			tagged,
			notFound,
			skipped: parsed.length - valid.length
		};
	}
};
