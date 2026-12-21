import { and, eq } from 'drizzle-orm';
import { card, recipient } from '#lib/server/db/schema.js';
import { parsePeople } from '#lib/people.js';
import { parseTags } from '#lib/tags.js';
import { seasonFor } from '#lib/season.js';
import type { DeliverPerson } from '#lib/deliver.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const season = seasonFor();
	const rows = await locals.db
		.select({
			id: recipient.id,
			envelopeName: recipient.envelopeName,
			people: recipient.people,
			city: recipient.city,
			address1: recipient.address1,
			tags: recipient.tags,
			status: card.status,
			printRound: card.printRound
		})
		.from(recipient)
		.leftJoin(card, and(eq(card.recipientId, recipient.id), eq(card.year, season)))
		.where(eq(recipient.archived, false));

	const people: DeliverPerson[] = rows.map(
		({ address1, city, status, printRound, tags, ...r }) => ({
			...r,
			people: parsePeople(r.people),
			city,
			hasAddress: Boolean(address1 && city),
			status: status ?? 'pending',
			printRound: printRound ?? null,
			tags: parseTags(tags)
		})
	);
	return { people };
};
