/**
 * Turns rows from the family's existing spreadsheet (or anything pasted from Excel)
 * into recipient records. Shared by the browser (for the preview) and the server
 * (which re-validates before writing).
 */

import { personList, type Person } from '#lib/people.js';
import { splitTags } from '#lib/tags.js';

export type ImportField =
	| 'printRound'
	| 'firstName'
	| 'lastName'
	| 'envelopeName'
	| 'address1'
	| 'address2'
	| 'city'
	| 'state'
	| 'zip'
	| 'country'
	| 'email'
	| 'phone'
	| 'tags';

/** Header names we recognise for each field, compared after normalising (lowercase, letters and digits only). */
const HEADER_ALIASES: Record<ImportField, string[]> = {
	printRound: ['printround', 'round'],
	firstName: ['firstname', 'first'],
	lastName: ['lastname', 'last', 'surname'],
	envelopeName: ['nametobeprintedonenvelope', 'envelopename', 'nameonenvelope', 'printedname'],
	address1: ['streetaddress', 'address', 'address1', 'street', 'streetaddressline1'],
	address2: ['streetaddressline2', 'address2', 'addressline2', 'apt', 'unit'],
	city: ['city', 'town'],
	state: ['state', 'province', 'region'],
	zip: ['zipcode', 'zip', 'postalcode', 'postcode'],
	country: ['country'],
	email: ['emailaddress', 'email'],
	phone: ['phonenumber', 'phone', 'mobile'],
	tags: ['relation', 'relationship', 'tags', 'tag', 'group', 'groups', 'category']
};

export type ImportedRecipient = {
	/** From the First Name and Last Name columns: at most one person. */
	people: Person[];
	envelopeName: string;
	address1: string;
	address2: string;
	city: string;
	state: string;
	zip: string;
	country: string;
	email: string;
	phone: string;
};

export type ImportRow = {
	/** 1-based row number in the source sheet, counting the header row, so it matches what Excel shows. */
	sourceRow: number;
	recipient: ImportedRecipient;
	printRound: number | null;
	/** An "H" in the Print Round column: the card was handed out, not mailed. */
	handDelivered: boolean;
	/** From a Relation or Tags column; several can be separated with commas. */
	tags: string[];
	/** Problems that mean the row can't be imported as-is. */
	errors: string[];
	/** Things worth a look, but the row can still be imported. */
	warnings: string[];
};

export type ParsedImport = {
	/** Which spreadsheet column fed each field (by header text), for showing the mapping. */
	mapping: Partial<Record<ImportField, string>>;
	unmappedHeaders: string[];
	rows: ImportRow[];
};

export type Cell = string | number | boolean | Date | null | undefined;

const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

const cellToString = (c: Cell): string => {
	if (c === null || c === undefined) return '';
	if (c instanceof Date) return c.toISOString().slice(0, 10);
	return String(c).replace(/\s+/g, ' ').trim();
};

/** Excel often stores zip codes as numbers, which drops leading zeros (02134 -> 2134). */
export const normaliseZip = (zip: string, country: string): string => {
	const isUS = !country || /^(us|usa|united states( of america)?)$/i.test(country.trim());
	if (isUS && /^\d{3,4}$/.test(zip)) return zip.padStart(5, '0');
	if (isUS && /^\d{9}$/.test(zip)) return `${zip.slice(0, 5)}-${zip.slice(5)}`;
	return zip;
};

export const parseRound = (
	raw: string
): { value: number | null; handDelivered?: boolean; error?: string } => {
	if (!raw) return { value: null };
	if (/^h(and)?[\s-]*(d(elivered)?)?$/i.test(raw.trim()))
		return { value: null, handDelivered: true };
	const n = Number(raw.replace(/^round\s*/i, ''));
	if (!Number.isInteger(n) || n < 1)
		return { value: null, error: `Print round "${raw}" isn't a whole number` };
	return { value: n };
};

/** Validates and tidies one recipient. Used for imports and (later) for the edit form. */
export const checkRecipient = (r: ImportedRecipient): { errors: string[]; warnings: string[] } => {
	const errors: string[] = [];
	const warnings: string[] = [];
	if (!r.envelopeName) errors.push('No name for the envelope');
	const missing = (['address1', 'city', 'state', 'zip'] as const).filter((k) => !r[k]);
	if (missing.length === 4) warnings.push('No mailing address');
	else if (missing.length > 0) {
		const labels = { address1: 'street', city: 'city', state: 'state', zip: 'zip' };
		warnings.push(`Address is missing ${missing.map((m) => labels[m]).join(', ')}`);
	}
	if (r.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email)) warnings.push('Email looks wrong');
	return { errors, warnings };
};

/**
 * Parse a sheet given as rows of cells. The first non-empty row is treated as the header.
 */
export const parseSheet = (sheet: Cell[][]): ParsedImport => {
	const headerIndex = sheet.findIndex((row) => row.some((c) => cellToString(c) !== ''));
	if (headerIndex === -1) return { mapping: {}, unmappedHeaders: [], rows: [] };

	const headers = sheet[headerIndex].map(cellToString);
	const columnFor: Partial<Record<ImportField, number>> = {};
	const mapping: Partial<Record<ImportField, string>> = {};
	const unmappedHeaders: string[] = [];

	headers.forEach((header, i) => {
		if (!header) return;
		const key = normaliseHeader(header);
		const field = (Object.keys(HEADER_ALIASES) as ImportField[]).find(
			(f) => columnFor[f] === undefined && HEADER_ALIASES[f].includes(key)
		);
		if (field) {
			columnFor[field] = i;
			mapping[field] = header;
		} else unmappedHeaders.push(header);
	});

	// The family sheet's first column holds round numbers and H (hand delivered), and its header
	// may be blank or something else. Use any unmapped column whose values all look like that.
	if (columnFor.printRound === undefined) {
		const body = sheet.slice(headerIndex + 1);
		const width = Math.max(headers.length, ...body.map((r) => r.length));
		for (let i = 0; i < width; i++) {
			if (Object.values(columnFor).includes(i)) continue;
			const values = body.map((r) => cellToString(r[i])).filter(Boolean);
			const looksLikeRounds =
				values.length > 0 &&
				values.some((v) => parseRound(v).handDelivered) &&
				values.every((v) => !parseRound(v).error);
			if (looksLikeRounds) {
				columnFor.printRound = i;
				mapping.printRound = headers[i] || `Column ${i + 1}`;
				const at = unmappedHeaders.indexOf(headers[i]);
				if (at !== -1) unmappedHeaders.splice(at, 1);
				break;
			}
		}
	}

	const get = (row: Cell[], f: ImportField) =>
		columnFor[f] === undefined ? '' : cellToString(row[columnFor[f]]);

	const rows: ImportRow[] = [];
	sheet.slice(headerIndex + 1).forEach((row, offset) => {
		if (!row.some((c) => cellToString(c) !== '')) return;

		const firstName = get(row, 'firstName');
		const lastName = get(row, 'lastName');
		const country = get(row, 'country');
		const recipient: ImportedRecipient = {
			people: personList(firstName, lastName),
			envelopeName: get(row, 'envelopeName'),
			address1: get(row, 'address1'),
			address2: get(row, 'address2'),
			city: get(row, 'city'),
			state: get(row, 'state'),
			zip: normaliseZip(get(row, 'zip'), country),
			country,
			email: get(row, 'email'),
			phone: get(row, 'phone')
		};

		const warnings: string[] = [];
		if (!recipient.envelopeName && (firstName || lastName)) {
			recipient.envelopeName = [firstName, lastName].filter(Boolean).join(' ');
			warnings.push(`No envelope name, so using "${recipient.envelopeName}"`);
		}

		const round = parseRound(get(row, 'printRound'));
		const checked = checkRecipient(recipient);
		rows.push({
			sourceRow: headerIndex + offset + 2,
			recipient,
			printRound: round.value,
			handDelivered: Boolean(round.handDelivered),
			tags: splitTags(get(row, 'tags')),
			errors: checked.errors,
			warnings: [...warnings, ...checked.warnings, ...(round.error ? [round.error] : [])]
		});
	});

	return { mapping, unmappedHeaders, rows };
};

/** Parse text copied from Excel (tab separated) or a CSV file. */
export const parseDelimitedText = (text: string): Cell[][] => {
	const delimiter = text.includes('\t') ? '\t' : ',';
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (ch === '"') quoted = false;
			else field += ch;
		} else if (ch === '"' && field === '') quoted = true;
		else if (ch === delimiter) {
			row.push(field);
			field = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += ch;
	}
	if (field !== '' || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows;
};

/** Key used to spot the same household already in the database. */
export const matchKey = (r: Pick<ImportedRecipient, 'envelopeName' | 'address1'>) =>
	`${normaliseHeader(r.envelopeName)}|${normaliseHeader(r.address1)}`;

/** Someone already in the list, as far as matching an import row needs. */
export type ExistingPerson = Pick<ImportedRecipient, 'envelopeName' | 'address1' | 'people'> & {
	id: string;
};

/**
 * Finds the person an import row updates: same envelope name and street, or, when the row
 * or the person has no street yet, the only person with that envelope name.
 */
export const findExisting = <P extends ExistingPerson>(
	people: readonly P[],
	r: Pick<ImportedRecipient, 'envelopeName' | 'address1'>
): P | undefined => {
	const key = matchKey(r);
	const exact = people.find((p) => matchKey(p) === key);
	if (exact) return exact;
	const name = normaliseHeader(r.envelopeName);
	const sameName = people.filter((p) => normaliseHeader(p.envelopeName) === name);
	if (sameName.length !== 1) return undefined;
	const [only] = sameName;
	return !normaliseHeader(r.address1) || !normaliseHeader(only.address1) ? only : undefined;
};

const firstWord = (s: string) => s.toLowerCase().match(/[a-z0-9]+/)?.[0] ?? '';

const sameName = (a: Person, b: Person) => {
	const last = normaliseHeader(a.last);
	const first = firstWord(a.first);
	return Boolean(last && first) && normaliseHeader(b.last) === last && firstWord(b.first) === first;
};

/**
 * Someone already in the list who is probably the same household under another name,
 * e.g. "Jonathan & Sabrina DiBacco" vs "The DiBacco Family" (Jonathan DiBacco).
 * Matches when anyone in the row and anyone in the household share a last name and
 * the first word of their first name.
 */
export const possibleDuplicate = <P extends ExistingPerson>(
	households: readonly P[],
	r: Pick<ImportedRecipient, 'people'>
): P | undefined =>
	households.find((h) => r.people.some((a) => h.people.some((b) => sameName(a, b))));

/**
 * The people to save when an import row updates a household already in the list,
 * or null to leave them alone. The sheet has at most one person per row, so once a
 * household has been given several people in the app, the sheet doesn't touch them.
 * Otherwise blanks in the sheet keep what's there, as for other fields.
 */
export const importedPeople = (
	current: readonly Person[],
	imported: readonly Person[]
): Person[] | null => {
	const [row] = imported;
	if (!row || current.length > 1) return null;
	const [now] = current;
	if (!now) return [row];
	const merged = { first: row.first || now.first, last: row.last || now.last };
	return merged.first === now.first && merged.last === now.last ? null : [merged];
};
