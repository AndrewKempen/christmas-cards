import type { CardStatus } from '#lib/server/db/schema.js';
import { formatPeople, peopleText, sortLastName, type Person } from '#lib/people.js';
import { sameTag } from '#lib/tags.js';

export type ListRecipient = {
	id: string;
	envelopeName: string;
	people: Person[];
	address1: string;
	address2: string;
	city: string;
	state: string;
	zip: string;
	country: string;
	status: CardStatus;
	printRound: number | null;
	tags: string[];
	updatedAt: number;
};

export type StatusFilter = 'all' | CardStatus;
/** 'any', 'none' (no round yet) or a round number as a string. */
export type RoundFilter = string;
/** '' (any tag), NO_TAG (people with no tags) or a tag name. */
export type TagFilter = string;
export const NO_TAG = ':none';
export const sortOptions = {
	lastName: 'Last name',
	envelopeName: 'Envelope name',
	place: 'City / state',
	round: 'Print round',
	recent: 'Recently changed'
} as const;
export type SortKey = keyof typeof sortOptions;

export type ListQuery = {
	search: string;
	status: StatusFilter;
	round: RoundFilter;
	tag: TagFilter;
	noAddress: boolean;
	sort: SortKey;
};

export const defaultQuery: ListQuery = {
	search: '',
	status: 'all',
	round: 'any',
	tag: '',
	noAddress: false,
	sort: 'lastName'
};

export const fold = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();

/**
 * The people's own names, for showing beside an envelope name that doesn't include them,
 * so "The DiBacco Family" reads "The DiBacco Family (Jonathan & Sabrina DiBacco)".
 * Empty when the envelope name already names everyone (by first name).
 */
export const realName = (r: { envelopeName: string; people: readonly Person[] }) => {
	const words = (s: string) =>
		fold(s)
			.split(/[^\p{L}\p{N}]+/u)
			.filter(Boolean);
	const envelope = new Set(words(r.envelopeName));
	const firsts = r.people.map((p) => words(p.first)[0]).filter(Boolean);
	if (!firsts.length || firsts.every((f) => envelope.has(f))) return '';
	return formatPeople(r.people);
};

export const hasAddress = (r: Pick<ListRecipient, 'address1' | 'city'>) =>
	Boolean(r.address1 && r.city);

const compareText = (a: string, b: string) => {
	// Blanks last, so people without a last name don't all bunch up at the top.
	if (!a !== !b) return a ? -1 : 1;
	return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
};

const comparators: Record<SortKey, (a: ListRecipient, b: ListRecipient) => number> = {
	lastName: (a, b) =>
		compareText(sortLastName(a.people), sortLastName(b.people)) ||
		compareText(a.envelopeName, b.envelopeName),
	envelopeName: (a, b) => compareText(a.envelopeName, b.envelopeName),
	place: (a, b) =>
		compareText(a.state, b.state) ||
		compareText(a.city, b.city) ||
		compareText(a.envelopeName, b.envelopeName),
	round: (a, b) =>
		(a.printRound ?? Infinity) - (b.printRound ?? Infinity) ||
		compareText(sortLastName(a.people), sortLastName(b.people)) ||
		compareText(a.envelopeName, b.envelopeName),
	recent: (a, b) => b.updatedAt - a.updatedAt
};

/** `keepId` stays in the results whatever the filters, e.g. while their tags are being edited. */
export const filterRecipients = (
	list: ListRecipient[],
	q: ListQuery,
	keepId?: string | null
): ListRecipient[] => {
	const terms = fold(q.search).split(/\s+/).filter(Boolean);
	return list
		.filter((r) => {
			if (keepId && r.id === keepId) return true;
			if (q.status !== 'all' && r.status !== q.status) return false;
			if (q.round === 'none' && r.printRound !== null) return false;
			if (q.round !== 'any' && q.round !== 'none' && r.printRound !== Number(q.round)) return false;
			if (q.tag === NO_TAG && r.tags.length > 0) return false;
			if (q.tag && q.tag !== NO_TAG && !r.tags.some((t) => sameTag(t, q.tag))) return false;
			if (q.noAddress && hasAddress(r)) return false;
			if (terms.length) {
				const haystack = fold(
					[
						r.envelopeName,
						peopleText(r.people),
						r.address1,
						r.address2,
						r.city,
						r.state,
						r.zip,
						...r.tags
					].join(' ')
				);
				if (!terms.every((t) => haystack.includes(t))) return false;
			}
			return true;
		})
		.sort(comparators[q.sort]);
};

export const queryFromParams = (params: Pick<URLSearchParams, 'get'>): ListQuery => {
	const status = params.get('status');
	const sort = params.get('sort');
	return {
		search: params.get('q') ?? '',
		status: (status &&
		['pending', 'hand_delivered', 'to_mail', 'mailed', 'returned', 'skipped'].includes(status)
			? status
			: 'all') as StatusFilter,
		round: params.get('round') ?? 'any',
		tag: params.get('tag') ?? '',
		noAddress: params.get('noAddress') === '1',
		sort: sort && sort in sortOptions ? (sort as SortKey) : 'lastName'
	};
};

export const queryToParams = (q: ListQuery): URLSearchParams => {
	const p = new URLSearchParams();
	if (q.search) p.set('q', q.search);
	if (q.status !== 'all') p.set('status', q.status);
	if (q.round !== 'any') p.set('round', q.round);
	if (q.tag) p.set('tag', q.tag);
	if (q.noAddress) p.set('noAddress', '1');
	if (q.sort !== 'lastName') p.set('sort', q.sort);
	return p;
};
