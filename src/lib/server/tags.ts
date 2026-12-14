import { eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.js';
import { recipient } from './db/schema.js';
import { eventInsert } from './history.js';
import { mergeTags, parseTags, removeTags, serialiseTags, tagCounts } from '#lib/tags.js';

export type TagChange = { kind: 'add' | 'remove'; tag: string };

/** Reads the bulk bar's tag form: action "addTag" or "removeTag" with the tag as value. */
export const readTagChange = (form: FormData): TagChange | null => {
	const action = form.get('action');
	const tag = form.get('value');
	if (typeof tag !== 'string' || !tag.trim()) return null;
	if (action === 'addTag') return { kind: 'add', tag };
	if (action === 'removeTag') return { kind: 'remove', tag };
	return null;
};

/** Adds or removes one tag on many recipients, leaving their other tags alone. */
export const updateTags = async (
	db: Db,
	{ ids, change, by }: { ids: string[]; change: TagChange; by: string }
) => {
	const wanted = new Set(ids);
	// Reading every row is cheap at this size and avoids D1's limit on bound parameters.
	const rows = (await db.select({ id: recipient.id, tags: recipient.tags }).from(recipient)).filter(
		(r) => wanted.has(r.id)
	);

	const statements: BatchItem<'sqlite'>[] = [];
	for (const row of rows) {
		const current = parseTags(row.tags);
		const next =
			change.kind === 'add' ? mergeTags(current, [change.tag]) : removeTags(current, [change.tag]);
		const stored = serialiseTags(next);
		if (stored === serialiseTags(current)) continue;
		statements.push(
			db.update(recipient).set({ tags: stored, updatedBy: by }).where(eq(recipient.id, row.id)),
			eventInsert(db, {
				recipientId: row.id,
				by,
				detail: {
					kind: 'changed',
					source: 'app',
					changes: { tags: [current.join(', '), next.join(', ')] }
				}
			})
		);
	}
	if (statements.length > 0) {
		await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
	}
	return statements.length / 2;
};

/** Every tag in use (including on archived people), for suggesting on the edit form. */
export const allTags = async (db: Db): Promise<string[]> => {
	const rows = await db.select({ tags: recipient.tags }).from(recipient);
	return tagCounts(rows.map((r) => parseTags(r.tags))).map((t) => t.tag);
};
