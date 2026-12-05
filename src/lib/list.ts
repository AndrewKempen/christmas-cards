import type { CardStatus } from '#lib/server/db/schema.js';

export type ListRecipient = {
	id: string;
	envelopeName: string;
	firstName: string;
	lastName: string;
	address1: string;
	address2: string;
	city: string;
	state: string;
	zip: string;
	country: string;
	status: CardStatus;
	printRound: number | null;
	updatedAt: number;
};

export type StatusFilter = 'all' | CardStatus;
/** 'any', 'none' (no round yet) or a round number as a string. */
export type RoundFilter = string;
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
	noAddress: boolean;
	sort: SortKey;
};

export const defaultQuery: ListQuery = {
	search: '',
	status: 'all',
	round: 'any',
	noAddress: false,
	sort: 'lastName'
};

export const fold = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();

export const hasAddress = (r: Pick<ListRecipient, 'address1' | 'city'>) =>
	Boolean(r.address1 && r.city);

const compareText = (a: string, b: string) => {
	// Blanks last, so people without a last name don't all bunch up at the top.
	if (!a !== !b) return a ? -1 : 1;
	return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
};

const comparators: Record<SortKey, (a: ListRecipient, b: ListRecipient) => number> = {
	lastName: (a, b) =>
		compareText(a.lastName, b.lastName) || compareText(a.envelopeName, b.envelopeName),
	envelopeName: (a, b) => compareText(a.envelopeName, b.envelopeName),
	place: (a, b) =>
		compareText(a.state, b.state) ||
		compareText(a.city, b.city) ||
		compareText(a.envelopeName, b.envelopeName),
	round: (a, b) =>
		(a.printRound ?? Infinity) - (b.printRound ?? Infinity) ||
		compareText(a.lastName, b.lastName) ||
		compareText(a.envelopeName, b.envelopeName),
	recent: (a, b) => b.updatedAt - a.updatedAt
};

export const filterRecipients = (list: ListRecipient[], q: ListQuery): ListRecipient[] => {
	const terms = fold(q.search).split(/\s+/).filter(Boolean);
	return list
		.filter((r) => {
			if (q.status !== 'all' && r.status !== q.status) return false;
			if (q.round === 'none' && r.printRound !== null) return false;
			if (q.round !== 'any' && q.round !== 'none' && r.printRound !== Number(q.round)) return false;
			if (q.noAddress && hasAddress(r)) return false;
			if (terms.length) {
				const haystack = fold(
					[
						r.envelopeName,
						r.firstName,
						r.lastName,
						r.address1,
						r.address2,
						r.city,
						r.state,
						r.zip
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
		['pending', 'hand_delivered', 'to_mail', 'mailed', 'skipped'].includes(status)
			? status
			: 'all') as StatusFilter,
		round: params.get('round') ?? 'any',
		noAddress: params.get('noAddress') === '1',
		sort: sort && sort in sortOptions ? (sort as SortKey) : 'lastName'
	};
};

export const queryToParams = (q: ListQuery): URLSearchParams => {
	const p = new URLSearchParams();
	if (q.search) p.set('q', q.search);
	if (q.status !== 'all') p.set('status', q.status);
	if (q.round !== 'any') p.set('round', q.round);
	if (q.noAddress) p.set('noAddress', '1');
	if (q.sort !== 'lastName') p.set('sort', q.sort);
	return p;
};
