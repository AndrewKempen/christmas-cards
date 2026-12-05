/**
 * Reads both sides of the Google Contacts sync and applies the choices made on the
 * review screen. The comparison itself lives in #lib/google-sync.ts.
 */
import { and, eq, ne } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.js';
import { googleAccount, googleLink, recipient } from './db/schema.js';
import { connectPeople, getAccount, GoogleError } from './google.js';
import {
	applyToPerson,
	buildPlan,
	diffValues,
	displayNameOf,
	itemVersion,
	mergeValues,
	personToValues,
	pickValues,
	valuesToNewPerson,
	type ContactRecord,
	type GPerson,
	type ItemChoice,
	type LinkRecord,
	type PairItem,
	type RecipientRecord,
	type SyncValues
} from '#lib/google-sync.js';

const parseBase = (json: string | null): SyncValues | null => {
	if (!json) return null;
	try {
		return pickValues(JSON.parse(json) as Record<string, unknown>);
	} catch {
		return null;
	}
};

/** Fetches everything from Google and the database and works out the differences. */
export const loadSync = async (db: Db) => {
	const account = await getAccount(db);
	if (!account) throw new GoogleError('No Google account is connected.', true);
	const people = await connectPeople(db);
	const [contactsRaw, recipients, links] = await Promise.all([
		people.listContacts(),
		db.select().from(recipient),
		db.select().from(googleLink)
	]);

	const raw = new Map<string, GPerson>();
	const contacts: ContactRecord[] = [];
	for (const p of contactsRaw) {
		if (!p.resourceName) continue;
		raw.set(p.resourceName, p);
		contacts.push({
			resourceName: p.resourceName,
			etag: p.etag ?? '',
			displayName: displayNameOf(p),
			values: personToValues(p)
		});
	}
	const recipientRecords: RecipientRecord[] = recipients.map((r) => ({
		id: r.id,
		archived: r.archived,
		version: String(r.updatedAt.getTime()),
		values: pickValues(r)
	}));
	const linkRecords: LinkRecord[] = links.map((l) => ({
		recipientId: l.recipientId,
		resourceName: l.resourceName,
		base: parseBase(l.base)
	}));

	return {
		account,
		people,
		raw,
		plan: buildPlan(recipientRecords, contacts, linkRecords),
		contactCount: contacts.length
	};
};

export type ApplyResult = {
	googleUpdated: number;
	googleCreated: number;
	appUpdated: number;
	linked: number;
	problems: string[];
};

/**
 * Applies the reviewed choices. Google is written first; the app only records what
 * Google accepted. Google contacts are never deleted.
 */
export const applySync = async (
	db: Db,
	choices: ItemChoice[],
	by: string
): Promise<ApplyResult> => {
	const { account, people, raw, plan } = await loadSync(db);
	const result: ApplyResult = {
		googleUpdated: 0,
		googleCreated: 0,
		appUpdated: 0,
		linked: 0,
		problems: []
	};
	const others = new Map(plan.others.map((o) => [o.resourceName, o]));

	const items = new Map(plan.items.map((i) => [i.id, i]));
	const linkTargets = new Set<string>();

	/** Work to do once Google has answered, keyed by contact resource name. */
	type AfterGoogle = (contact: GPerson) => void;
	const updates: { person: GPerson; name: string; then: AfterGoogle }[] = [];
	const creates: { person: GPerson; name: string; then: AfterGoogle }[] = [];
	const statements: BatchItem<'sqlite'>[] = [];
	const now = new Date();

	const saveLink = (recipientId: string, resourceName: string, base: SyncValues) => {
		const values = { resourceName, base: JSON.stringify(base), syncedAt: now };
		// A contact can only be linked once; drop any stale link that points at it.
		statements.push(
			db
				.delete(googleLink)
				.where(
					and(eq(googleLink.resourceName, resourceName), ne(googleLink.recipientId, recipientId))
				)
		);
		statements.push(
			db
				.insert(googleLink)
				.values({ recipientId, ...values })
				.onConflictDoUpdate({ target: googleLink.recipientId, set: values })
		);
	};

	const updateRecipient = (id: string, set: Partial<typeof recipient.$inferInsert>) => {
		statements.push(
			db
				.update(recipient)
				.set({ ...set, updatedBy: by })
				.where(eq(recipient.id, id))
		);
	};

	/** Syncs a recipient with a contact, both for matched pairs and ones linked by hand. */
	const syncPair = (
		item: Pick<PairItem, 'recipient' | 'contact' | 'diffs' | 'linked'>,
		fields: ItemChoice['fields']
	) => {
		const { recipient: r, contact: c } = item;
		const { merged, toApp, toGoogle } = mergeValues(r.values, c.values, item.diffs, fields ?? {});
		const finish = () => {
			if (toApp.length) {
				updateRecipient(r.id, Object.fromEntries(toApp.map((f) => [f, merged[f]])));
				result.appUpdated++;
			}
			if (!item.linked) result.linked++;
			saveLink(r.id, c.resourceName, merged);
		};
		if (toGoogle.length) {
			updates.push({
				person: applyToPerson(raw.get(c.resourceName)!, merged, toGoogle),
				name: r.values.envelopeName,
				then: finish
			});
		} else finish();
	};

	for (const choice of choices) {
		const item = items.get(choice.id);
		if (!item || choice.action === 'skip') continue;
		const r = item.recipient;
		if (itemVersion(item) !== choice.version) {
			result.problems.push(
				`${r.values.envelopeName}: changed while you were reviewing, so it was skipped.`
			);
			continue;
		}

		if (item.kind === 'pair') {
			syncPair(item, choice.fields);
		} else if (choice.action === 'create') {
			creates.push({
				person: valuesToNewPerson(r.values),
				name: r.values.envelopeName,
				then: (created) => saveLink(r.id, created.resourceName!, r.values)
			});
		} else if (choice.action === 'link' && choice.linkTo) {
			const contact = others.get(choice.linkTo);
			if (!contact || linkTargets.has(choice.linkTo)) {
				result.problems.push(`${r.values.envelopeName}: that Google contact can't be linked.`);
				continue;
			}
			linkTargets.add(choice.linkTo);
			syncPair(
				{
					recipient: r,
					contact,
					linked: false,
					diffs: diffValues(r.values, contact.values, null)
				},
				choice.fields
			);
		}
	}

	// Google first. Anything it rejects is left out of the app changes.
	if (updates.length) {
		const done = await people.updateContacts(updates.map((u) => u.person));
		for (const u of updates) {
			const res = done.get(u.person.resourceName!);
			if (!res || 'error' in res) result.problems.push(`${u.name}: ${res?.error ?? 'not updated'}`);
			else {
				result.googleUpdated++;
				u.then(res);
			}
		}
	}
	if (creates.length) {
		const done = await people.createContacts(creates.map((c) => c.person));
		creates.forEach((c, i) => {
			const res = done[i];
			if ('error' in res) result.problems.push(`${c.name}: ${res.error}`);
			else {
				result.googleCreated++;
				c.then(res);
			}
		});
	}
	statements.push(
		db.update(googleAccount).set({ lastSyncedAt: now }).where(eq(googleAccount.id, account.id))
	);
	await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
	return result;
};
