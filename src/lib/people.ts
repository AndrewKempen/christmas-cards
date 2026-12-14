/**
 * The people in a household, e.g. Jonathan and Sabrina DiBacco and their kids.
 * A recipient (one envelope, one address) can have any number of them.
 * They're stored on the recipient as a JSON array of { first, last }.
 */

export type Person = { first: string; last: string };

export const MAX_PEOPLE = 12;
const MAX_NAME_LENGTH = 100;

const tidy = (s: unknown) =>
	typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim() : '';

/** Trims names and drops people with neither a first nor a last name. */
export const normalisePeople = (people: readonly unknown[]): Person[] => {
	const out: Person[] = [];
	for (const raw of people) {
		if (!raw || typeof raw !== 'object') continue;
		const p = raw as Record<string, unknown>;
		const person = { first: tidy(p.first), last: tidy(p.last) };
		if (!person.first && !person.last) continue;
		out.push(person);
		if (out.length >= MAX_PEOPLE) break;
	}
	return out;
};

/** Reads the stored JSON, tolerating anything odd so one bad row can't break the list. */
export const parsePeople = (stored: string | null | undefined): Person[] => {
	if (!stored) return [];
	try {
		const value: unknown = JSON.parse(stored);
		return Array.isArray(value) ? normalisePeople(value) : [];
	} catch {
		return [];
	}
};

export const serialisePeople = (people: readonly Person[]): string =>
	JSON.stringify(normalisePeople(people));

/** One person from a first and last name, or none if both are blank. */
export const personList = (first: string, last: string): Person[] =>
	normalisePeople([{ first, last }]);

const joinAnd = (parts: string[]) =>
	parts.length <= 2 ? parts.join(' & ') : `${parts.slice(0, -1).join(', ')} & ${parts.at(-1)}`;

const sameText = (a: string, b: string) =>
	a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/**
 * Everyone's names in one line, sharing a last name where people next to each other have
 * the same one: "Jonathan & Sabrina DiBacco", "Ann Lee, Bob & Cara Smith".
 */
export const formatPeople = (people: readonly Person[]): string => {
	const groups: { firsts: string[]; last: string }[] = [];
	for (const p of people) {
		const prev = groups.at(-1);
		if (prev && p.last && sameText(prev.last, p.last) && p.first && prev.firsts.length) {
			prev.firsts.push(p.first);
		} else {
			groups.push({ firsts: p.first ? [p.first] : [], last: p.last });
		}
	}
	const parts = groups.map((g) => [joinAnd(g.firsts), g.last].filter(Boolean).join(' '));
	return parts.length > 1 && groups.every((g) => g.firsts.length === 1)
		? joinAnd(parts)
		: parts.join(', ');
};

/** The last name to sort a household by: the first person's who has one. */
export const sortLastName = (people: readonly Person[]): string =>
	people.find((p) => p.last)?.last ?? '';

/** Every first and last name, for searching. */
export const peopleText = (people: readonly Person[]): string =>
	people.flatMap((p) => [p.first, p.last]).join(' ');
