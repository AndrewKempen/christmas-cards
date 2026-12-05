/**
 * Two-way sync between recipients and Google Contacts: the parts that don't talk to
 * Google or the database, so they can be unit tested and reused in the browser.
 *
 * - Mapping between a Google `Person` and the recipient fields.
 * - Matching recipients to contacts.
 * - A three-way comparison (app, Google, and the values both had at the last sync) that
 *   suggests a direction for each differing field.
 * - Building the review plan the sync page shows.
 */
import { normaliseZip } from '#lib/import/spreadsheet.js';

export const SYNC_FIELDS = [
	'envelopeName',
	'firstName',
	'lastName',
	'address1',
	'address2',
	'city',
	'state',
	'zip',
	'country',
	'email',
	'phone'
] as const;
export type SyncField = (typeof SYNC_FIELDS)[number];
export type SyncValues = Record<SyncField, string>;
export type Side = 'app' | 'google';

export const FIELD_LABELS: Record<SyncField, string> = {
	envelopeName: 'Envelope name',
	firstName: 'First name',
	lastName: 'Last name',
	address1: 'Street',
	address2: 'Street line 2',
	city: 'City',
	state: 'State',
	zip: 'Zip',
	country: 'Country',
	email: 'Email',
	phone: 'Phone'
};

/** The Google custom field ("Custom field" in Google Contacts) that holds the envelope name. */
export const ENVELOPE_KEY = 'Envelope name';

export const emptyValues = (): SyncValues =>
	Object.fromEntries(SYNC_FIELDS.map((f) => [f, ''])) as SyncValues;

export const pickValues = (from: Partial<Record<SyncField, unknown>>): SyncValues => {
	const out = emptyValues();
	for (const f of SYNC_FIELDS) {
		const v = from[f];
		out[f] = typeof v === 'string' ? v.trim() : '';
	}
	return out;
};

const joinName = (first: string, last: string) => [first, last].filter((s) => s.trim()).join(' ');

// ---------------------------------------------------------------------------------------
// Comparing values

const squash = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const isUS = (country: string) =>
	/^(|us|usa|u\.?s\.?a?\.?|united states( of america)?)$/i.test(country.trim());

/** Digits of a phone number, without a leading US country code. */
const phoneDigits = (s: string) => {
	const d = s.replace(/\D/g, '');
	return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
};

/** "1 Main Street" and "1 Main St" are the same address. */
const STREET_WORDS: Record<string, string> = {
	street: 'st',
	avenue: 'ave',
	av: 'ave',
	road: 'rd',
	drive: 'dr',
	lane: 'ln',
	court: 'ct',
	boulevard: 'blvd',
	place: 'pl',
	terrace: 'ter',
	circle: 'cir',
	highway: 'hwy',
	parkway: 'pkwy',
	square: 'sq',
	trail: 'trl',
	apartment: 'apt',
	suite: 'ste',
	north: 'n',
	south: 's',
	east: 'e',
	west: 'w'
};

/** A form of a field's value that ignores differences nobody cares about (case, spacing, "USA" vs blank). */
export const comparable = (field: SyncField, value: string, country = ''): string => {
	switch (field) {
		case 'phone':
			return phoneDigits(value);
		case 'country':
			return isUS(value) ? '' : squash(value);
		case 'zip':
			return squash(normaliseZip(value.trim(), country));
		case 'address1':
		case 'address2':
			return squash(value.replace(/[.,#]/g, ' '))
				.split(' ')
				.map((w) => STREET_WORDS[w] ?? w)
				.join(' ');
		default:
			return squash(value);
	}
};

const same = (field: SyncField, a: SyncValues, b: SyncValues) =>
	comparable(field, a[field], a.country) === comparable(field, b[field], b.country);

// ---------------------------------------------------------------------------------------
// Google People API shapes (only what we read or write)

type FieldMetadata = { primary?: boolean; source?: { type?: string; id?: string } };
export type GName = {
	metadata?: FieldMetadata;
	displayName?: string;
	givenName?: string;
	familyName?: string;
	middleName?: string;
	unstructuredName?: string;
	[key: string]: unknown;
};
export type GValue = {
	metadata?: FieldMetadata;
	value?: string;
	type?: string;
	[key: string]: unknown;
};
export type GAddress = {
	metadata?: FieldMetadata;
	type?: string;
	formattedValue?: string;
	streetAddress?: string;
	extendedAddress?: string;
	poBox?: string;
	city?: string;
	region?: string;
	postalCode?: string;
	country?: string;
	countryCode?: string;
	[key: string]: unknown;
};
export type GUserDefined = { metadata?: FieldMetadata; key?: string; value?: string };
export type GPerson = {
	resourceName?: string;
	etag?: string;
	names?: GName[];
	emailAddresses?: GValue[];
	phoneNumbers?: GValue[];
	addresses?: GAddress[];
	userDefined?: GUserDefined[];
};

/** The fields we ask Google for and write back. */
export const PERSON_FIELDS = 'names,emailAddresses,phoneNumbers,addresses,userDefined';
export const UPDATE_FIELDS = 'names,emailAddresses,phoneNumbers,addresses,userDefined';

const primaryIndex = <T extends { metadata?: FieldMetadata }>(list: T[] | undefined) => {
	if (!list?.length) return -1;
	const i = list.findIndex((x) => x.metadata?.primary);
	return i >= 0 ? i : 0;
};

/** The home address if there is one, else the primary, else the first. */
const addressIndex = (list: GAddress[] | undefined) => {
	if (!list?.length) return -1;
	const home = list.findIndex((a) => a.type?.toLowerCase() === 'home');
	return home >= 0 ? home : primaryIndex(list);
};

export const personToValues = (p: GPerson): SyncValues => {
	const v = emptyValues();
	const name = p.names?.[primaryIndex(p.names)];
	v.firstName = name?.givenName?.trim() ?? '';
	v.lastName = name?.familyName?.trim() ?? '';
	v.email = p.emailAddresses?.[primaryIndex(p.emailAddresses)]?.value?.trim() ?? '';
	v.phone = p.phoneNumbers?.[primaryIndex(p.phoneNumbers)]?.value?.trim() ?? '';

	const a = p.addresses?.[addressIndex(p.addresses)];
	if (a) {
		const lines = (a.streetAddress ?? '')
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		v.address1 = lines[0] ?? (a.poBox ? `PO Box ${a.poBox}` : '');
		v.address2 = [...lines.slice(1), a.extendedAddress?.trim() ?? ''].filter(Boolean).join(', ');
		v.city = a.city?.trim() ?? '';
		v.state = a.region?.trim() ?? '';
		v.zip = a.postalCode?.trim() ?? '';
		v.country = a.country?.trim() || (isUS(a.countryCode ?? '') ? '' : (a.countryCode ?? ''));
	}

	const envelope = p.userDefined?.find(
		(u) => u.key?.trim().toLowerCase() === ENVELOPE_KEY.toLowerCase()
	);
	v.envelopeName =
		envelope?.value?.trim() || joinName(v.firstName, v.lastName) || name?.displayName?.trim() || '';
	return v;
};

export const displayNameOf = (p: GPerson) =>
	p.names?.[primaryIndex(p.names)]?.displayName?.trim() ||
	personToValues(p).envelopeName ||
	'(no name)';

const ADDRESS_FIELDS = ['address1', 'address2', 'city', 'state', 'zip', 'country'] as const;

/**
 * Returns a copy of `person` with the given fields set from `values`, ready for an update.
 * Other names, emails, numbers and addresses on the contact are left alone: only the
 * primary (or home) one is changed. A field set to blank removes that entry.
 */
export const applyToPerson = (
	person: GPerson,
	values: SyncValues,
	fields: SyncField[]
): GPerson => {
	const out: GPerson = structuredClone({
		resourceName: person.resourceName,
		etag: person.etag,
		names: person.names ?? [],
		emailAddresses: person.emailAddresses ?? [],
		phoneNumbers: person.phoneNumbers ?? [],
		addresses: person.addresses ?? [],
		userDefined: person.userDefined ?? []
	});
	const has = (f: SyncField) => fields.includes(f);

	if (has('firstName') || has('lastName')) {
		const i = primaryIndex(out.names);
		const name: GName = i >= 0 ? { ...out.names![i] } : {};
		if (has('firstName')) name.givenName = values.firstName;
		if (has('lastName')) name.familyName = values.lastName;
		// Google rebuilds these from the parts; a stale free-form name would win otherwise.
		delete name.unstructuredName;
		delete name.displayName;
		delete name.displayNameLastFirst;
		if (i >= 0) out.names![i] = name;
		else out.names!.push(name);
		if (!name.givenName && !name.familyName && !name.middleName) {
			out.names = out.names!.filter((n) => n !== name);
		}
	}

	for (const [field, key] of [
		['email', 'emailAddresses'],
		['phone', 'phoneNumbers']
	] as const) {
		if (!has(field)) continue;
		const list = out[key]!;
		const i = primaryIndex(list);
		if (!values[field]) {
			if (i >= 0) list.splice(i, 1);
		} else if (i >= 0) list[i] = { ...list[i], value: values[field] };
		else list.push({ value: values[field], type: 'home' });
	}

	if (ADDRESS_FIELDS.some(has)) {
		const list = out.addresses!;
		const i = addressIndex(list);
		const a: GAddress = i >= 0 ? { ...list[i] } : { type: 'home' };
		const current = i >= 0 ? personToValues({ addresses: [list[i]] }) : emptyValues();
		const pick = (f: (typeof ADDRESS_FIELDS)[number]) => (has(f) ? values[f] : current[f]);
		a.streetAddress = pick('address1');
		a.extendedAddress = pick('address2');
		a.city = pick('city');
		a.region = pick('state');
		a.postalCode = pick('zip');
		if (has('country')) {
			a.country = values.country;
			delete a.countryCode;
		}
		delete a.formattedValue;
		if (has('address1') || has('address2')) delete a.poBox;
		const empty = !ADDRESS_FIELDS.some((f) => pick(f));
		if (i >= 0) {
			if (empty) list.splice(i, 1);
			else list[i] = a;
		} else if (!empty) list.push(a);
	}

	if (has('envelopeName') || has('firstName') || has('lastName')) {
		// Only keep a custom envelope name when it says something the name doesn't.
		const name = out.names?.[primaryIndex(out.names)];
		const plain = joinName(name?.givenName ?? '', name?.familyName ?? '');
		const isEnvelope = (u: GUserDefined) =>
			u.key?.trim().toLowerCase() === ENVELOPE_KEY.toLowerCase();
		const existing = out.userDefined!.find(isEnvelope);
		const wanted = has('envelopeName') ? values.envelopeName : (existing?.value ?? '');
		out.userDefined = out.userDefined!.filter((u) => !isEnvelope(u));
		if (wanted && squash(wanted) !== squash(plain)) {
			out.userDefined.push({ ...existing, key: ENVELOPE_KEY, value: wanted });
		}
	}

	return out;
};

/** A new contact for a recipient. */
export const valuesToNewPerson = (values: SyncValues): GPerson => {
	const named = !!(values.firstName || values.lastName);
	const base: GPerson = named
		? {}
		: // "The Smith Family" with no first/last name: use the envelope name as the name.
			{ names: [{ givenName: values.envelopeName }] };
	const person = applyToPerson(
		base,
		values,
		SYNC_FIELDS.filter((f) => (named ? true : f !== 'firstName' && f !== 'lastName'))
	);
	delete person.resourceName;
	delete person.etag;
	return person;
};

// ---------------------------------------------------------------------------------------
// Differences

export type FieldDiff = {
	field: SyncField;
	app: string;
	google: string;
	/** Which side's value we'd keep if the person doesn't choose. */
	suggested: Side;
	/** Both sides changed since the last sync (or, on a first sync, both have a value). */
	conflict: boolean;
};

/** A contact without its own envelope name just has its name there. */
const isPlainName = (v: SyncValues) =>
	squash(v.envelopeName) === squash(joinName(v.firstName, v.lastName));

/**
 * Compares a recipient with a contact. `base` is what both had when they were last synced,
 * or null for a first sync. A side that changed since then wins; a side that's blank on a
 * first sync gets filled in from the other.
 */
export const diffValues = (app: SyncValues, google: SyncValues, base: SyncValues | null) => {
	const g = { ...google };
	// A recipient like "The Smith Family" with no first/last name is stored in Google with
	// the envelope name as its name. Don't offer to blank the name on either side.
	if (
		!app.firstName &&
		!app.lastName &&
		squash(joinName(g.firstName, g.lastName)) === squash(app.envelopeName)
	) {
		g.firstName = '';
		g.lastName = '';
	}

	const diffs: FieldDiff[] = [];
	for (const field of SYNC_FIELDS) {
		if (same(field, app, g)) continue;
		let suggested: Side;
		let conflict = false;
		if (base) {
			const appChanged = !same(field, app, base);
			const googleChanged = !same(field, g, base);
			if (appChanged && !googleChanged) suggested = 'app';
			else if (googleChanged && !appChanged) suggested = 'google';
			else {
				suggested = 'app';
				conflict = true;
			}
		} else if (!app[field]) suggested = 'google';
		else if (!g[field] || (field === 'envelopeName' && isPlainName(g))) suggested = 'app';
		else {
			suggested = 'app';
			conflict = true;
		}
		diffs.push({ field, app: app[field], google: google[field], suggested, conflict });
	}
	return diffs;
};

/** Values after applying the chosen direction for each differing field. */
export const mergeValues = (
	app: SyncValues,
	google: SyncValues,
	diffs: FieldDiff[],
	choice: Partial<Record<SyncField, Side>>
) => {
	const merged = { ...app };
	const toApp: SyncField[] = [];
	const toGoogle: SyncField[] = [];
	for (const d of diffs) {
		const side = choice[d.field] ?? d.suggested;
		if (side === 'google') {
			merged[d.field] = google[d.field];
			toApp.push(d.field);
		} else toGoogle.push(d.field);
	}
	if (toApp.some((f) => f === 'zip' || f === 'country')) {
		merged.zip = normaliseZip(merged.zip, merged.country);
	}
	if (!merged.envelopeName) merged.envelopeName = joinName(merged.firstName, merged.lastName);
	return { merged, toApp, toGoogle };
};

// ---------------------------------------------------------------------------------------
// Matching

export type RecipientRecord = {
	id: string;
	archived: boolean;
	/** Changes when the recipient is edited, to spot edits made during review. */
	version: string;
	values: SyncValues;
};
export type ContactRecord = {
	resourceName: string;
	etag: string;
	displayName: string;
	values: SyncValues;
};
export type LinkRecord = { recipientId: string; resourceName: string; base: SyncValues | null };

const keysOf = (v: SyncValues) => {
	const full = squash(joinName(v.firstName, v.lastName));
	const zip5 = comparable('zip', v.zip, v.country).slice(0, 5);
	const street = comparable('address1', v.address1);
	return {
		email: comparable('email', v.email),
		phone: phoneDigits(v.phone).length >= 7 ? phoneDigits(v.phone) : '',
		full,
		envelope: squash(v.envelopeName),
		last: squash(v.lastName),
		zip5,
		street
	};
};
type Keys = ReturnType<typeof keysOf>;

/** How likely two records are the same household. 50 or more counts as a match. */
export const matchScore = (a: Keys, g: Keys) => {
	let score = 0;
	if (a.email && a.email === g.email) score += 100;
	if (a.phone && a.phone === g.phone) score += 80;
	if (a.full && a.full === g.full) score += 50;
	if (a.envelope && (a.envelope === g.envelope || a.envelope === g.full)) score += 40;
	const sameZip = !!a.zip5 && a.zip5 === g.zip5;
	if (a.last && a.last === g.last) score += sameZip ? 50 : 10;
	if (a.street && a.street === g.street && sameZip) score += 30;
	return score;
};
export const MATCH_THRESHOLD = 50;

/** Pairs up recipients and contacts, best matches first, each used at most once. */
export const matchRecords = (recipients: RecipientRecord[], contacts: ContactRecord[]) => {
	const contactKeys = contacts.map((c) => keysOf(c.values));
	// Index contacts by anything that can make a match, so we don't compare every pair.
	const index = new Map<string, number[]>();
	const add = (key: string, i: number) => {
		if (!key) return;
		const list = index.get(key);
		if (list) list.push(i);
		else index.set(key, [i]);
	};
	contactKeys.forEach((k, i) => {
		add(`e:${k.email}`, i);
		add(`p:${k.phone}`, i);
		add(`n:${k.full}`, i);
		add(`n:${k.envelope}`, i);
		add(`l:${k.last}`, i);
	});

	const candidates: { r: number; c: number; score: number }[] = [];
	recipients.forEach((rec, r) => {
		const k = keysOf(rec.values);
		const seen = new Set<number>();
		for (const key of [
			`e:${k.email}`,
			`p:${k.phone}`,
			`n:${k.full}`,
			`n:${k.envelope}`,
			`l:${k.last}`
		]) {
			if (key.length <= 2) continue;
			for (const c of index.get(key) ?? []) {
				if (seen.has(c)) continue;
				seen.add(c);
				const score = matchScore(k, contactKeys[c]);
				if (score >= MATCH_THRESHOLD) candidates.push({ r, c, score });
			}
		}
	});
	candidates.sort((a, b) => b.score - a.score);

	const usedR = new Set<number>();
	const usedC = new Set<number>();
	const pairs: [RecipientRecord, ContactRecord][] = [];
	for (const { r, c } of candidates) {
		if (usedR.has(r) || usedC.has(c)) continue;
		usedR.add(r);
		usedC.add(c);
		pairs.push([recipients[r], contacts[c]]);
	}
	return pairs;
};

// ---------------------------------------------------------------------------------------
// The review plan

export type PairItem = {
	kind: 'pair';
	id: string;
	recipient: RecipientRecord;
	contact: ContactRecord;
	/** Already linked by an earlier sync, rather than matched just now. */
	linked: boolean;
	diffs: FieldDiff[];
};
export type AppAction = 'create' | 'link' | 'skip';
export type AppOnlyItem = {
	kind: 'app';
	id: string;
	recipient: RecipientRecord;
	actions: AppAction[];
	note?: string;
};
export type PlanItem = PairItem | AppOnlyItem;
/** A contact that isn't linked or matched, offered when linking someone by hand. */
export type OtherContact = Pick<ContactRecord, 'resourceName' | 'etag' | 'displayName' | 'values'>;
export type SyncPlan = { items: PlanItem[]; inSync: number; others: OtherContact[] };

export const itemVersion = (item: PlanItem) =>
	item.kind === 'pair' ? `${item.contact.etag}|${item.recipient.version}` : item.recipient.version;

/**
 * Works out what's different for each active recipient. Every Google contact is a
 * candidate match, so someone already in Google gets linked instead of added twice.
 * Contacts that don't match a recipient are left alone.
 */
export const buildPlan = (
	recipients: RecipientRecord[],
	contacts: ContactRecord[],
	links: LinkRecord[]
): SyncPlan => {
	const active = recipients.filter((r) => !r.archived);
	const contactByName = new Map(contacts.map((c) => [c.resourceName, c]));
	const linkByRecipient = new Map(links.map((l) => [l.recipientId, l]));
	const items: PlanItem[] = [];
	let inSync = 0;
	const usedC = new Set<string>(links.map((l) => l.resourceName));
	const free: RecipientRecord[] = [];

	for (const r of active) {
		const link = linkByRecipient.get(r.id);
		if (!link) {
			free.push(r);
			continue;
		}
		const c = contactByName.get(link.resourceName);
		if (!c) {
			items.push({
				kind: 'app',
				id: `a:${r.id}`,
				recipient: r,
				actions: ['skip', 'create', 'link'],
				note: 'Their linked contact was deleted from Google'
			});
			continue;
		}
		const diffs = diffValues(r.values, c.values, link.base);
		if (!diffs.length) inSync++;
		else
			items.push({ kind: 'pair', id: `p:${r.id}`, recipient: r, contact: c, linked: true, diffs });
	}

	const candidates = contacts.filter((c) => !usedC.has(c.resourceName));
	const matchedR = new Set<string>();
	for (const [r, c] of matchRecords(free, candidates)) {
		matchedR.add(r.id);
		usedC.add(c.resourceName);
		const diffs = diffValues(r.values, c.values, null);
		items.push({ kind: 'pair', id: `p:${r.id}`, recipient: r, contact: c, linked: false, diffs });
	}
	for (const r of free) {
		if (matchedR.has(r.id)) continue;
		items.push({
			kind: 'app',
			id: `a:${r.id}`,
			recipient: r,
			actions: ['create', 'link', 'skip']
		});
	}

	const others = contacts
		.filter((c) => !usedC.has(c.resourceName) && c.displayName !== '(no name)')
		.map(({ resourceName, etag, displayName, values }) => ({
			resourceName,
			etag,
			displayName,
			values
		}))
		.sort((a, b) => a.displayName.localeCompare(b.displayName));
	return { items, inSync, others };
};

// ---------------------------------------------------------------------------------------
// Choices sent back from the review screen

export type ItemChoice = {
	id: string;
	version: string;
	/** For pairs: 'apply' or 'skip'. Otherwise one of the item's actions. */
	action: string;
	fields?: Partial<Record<SyncField, Side>>;
	/** For an app-only item linked by hand: the contact's resource name. */
	linkTo?: string;
};

export const readChoices = (raw: unknown): ItemChoice[] => {
	if (!Array.isArray(raw)) return [];
	const sides = new Set(['app', 'google']);
	return raw.flatMap((c): ItemChoice[] => {
		if (!c || typeof c !== 'object') return [];
		const o = c as Record<string, unknown>;
		if (typeof o.id !== 'string' || typeof o.version !== 'string' || typeof o.action !== 'string')
			return [];
		const fields: Partial<Record<SyncField, Side>> = {};
		if (o.fields && typeof o.fields === 'object') {
			for (const f of SYNC_FIELDS) {
				const side = (o.fields as Record<string, unknown>)[f];
				if (typeof side === 'string' && sides.has(side)) fields[f] = side as Side;
			}
		}
		return [
			{
				id: o.id,
				version: o.version,
				action: o.action,
				fields,
				linkTo: typeof o.linkTo === 'string' ? o.linkTo : undefined
			}
		];
	});
};
