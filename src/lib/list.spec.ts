import { describe, expect, it } from 'vitest';
import {
	realName,
	defaultQuery,
	filterRecipients,
	queryFromParams,
	queryToParams,
	type ListRecipient
} from './list.js';

const base: ListRecipient = {
	id: '',
	envelopeName: '',
	people: [],
	address1: '1 Main St',
	address2: '',
	city: 'Boston',
	state: 'MA',
	zip: '02134',
	country: '',
	status: 'pending',
	printRound: null,
	tags: [],
	updatedAt: 0
};
const people: ListRecipient[] = [
	{
		...base,
		id: 'a',
		envelopeName: 'The Smiths',
		people: [{ first: '', last: 'Smith' }],
		status: 'mailed',
		printRound: 1,
		updatedAt: 3
	},
	{
		...base,
		id: 'b',
		envelopeName: 'José Álvarez',
		people: [{ first: '', last: 'Álvarez' }],
		city: 'Austin',
		state: 'TX',
		updatedAt: 1
	},
	{
		...base,
		id: 'c',
		envelopeName: 'Grandma Rose',
		address1: '',
		city: '',
		status: 'hand_delivered',
		updatedAt: 2
	},
	{
		...base,
		id: 'd',
		envelopeName: 'The Lees',
		people: [{ first: '', last: 'Lee' }],
		status: 'to_mail',
		printRound: 2,
		updatedAt: 0
	}
];
const ids = (list: ListRecipient[]) => list.map((r) => r.id);

describe('filterRecipients', () => {
	it('finds anyone in the household', () => {
		const family: ListRecipient = {
			...base,
			id: 'f',
			envelopeName: 'The Kira Family',
			people: [
				{ first: 'Kim', last: 'Kira' },
				{ first: 'Jennifer', last: 'Kira' }
			]
		};
		expect(
			ids(filterRecipients([family, ...people], { ...defaultQuery, search: 'jennifer' }))
		).toEqual(['f']);
	});
	it('sorts by last name with blanks last', () => {
		expect(ids(filterRecipients(people, defaultQuery))).toEqual(['b', 'd', 'a', 'c']);
	});
	it('searches names and addresses, ignoring accents and case', () => {
		expect(ids(filterRecipients(people, { ...defaultQuery, search: 'jose' }))).toEqual(['b']);
		expect(ids(filterRecipients(people, { ...defaultQuery, search: 'boston smith' }))).toEqual([
			'a'
		]);
	});
	it('filters by status, round and missing address', () => {
		expect(ids(filterRecipients(people, { ...defaultQuery, status: 'to_mail' }))).toEqual(['d']);
		expect(ids(filterRecipients(people, { ...defaultQuery, round: '1' }))).toEqual(['a']);
		expect(ids(filterRecipients(people, { ...defaultQuery, round: 'none' }))).toEqual(['b', 'c']);
		expect(ids(filterRecipients(people, { ...defaultQuery, noAddress: true }))).toEqual(['c']);
	});
	it('sorts by round, place and recency', () => {
		expect(ids(filterRecipients(people, { ...defaultQuery, sort: 'round' }))).toEqual([
			'a',
			'd',
			'b',
			'c'
		]);
		expect(ids(filterRecipients(people, { ...defaultQuery, sort: 'place' }))).toEqual([
			'd',
			'a',
			'c',
			'b'
		]);
		expect(ids(filterRecipients(people, { ...defaultQuery, sort: 'recent' }))).toEqual([
			'a',
			'c',
			'b',
			'd'
		]);
	});
});

describe('query params', () => {
	it('round-trips and ignores junk', () => {
		const q = {
			search: 'smith',
			status: 'mailed',
			round: '2',
			tag: 'Joy Friend',
			noAddress: true,
			sort: 'recent'
		} as const;
		expect(queryFromParams(queryToParams(q))).toEqual(q);
		expect(queryToParams(defaultQuery).toString()).toBe('');
		expect(queryFromParams(new URLSearchParams('status=bogus&sort=nope'))).toEqual(defaultQuery);
	});
});

describe('realName', () => {
	const r = (envelopeName: string, first: string, last: string) =>
		realName({ envelopeName, people: [{ first, last }] });
	it('names the person behind a family name', () => {
		expect(r('The DiBacco Family', 'Angelica', 'DiBacco')).toBe('Angelica DiBacco');
		expect(r('The Miura Family', 'Todd, Kristie, Brittany', 'Miura')).toBe(
			'Todd, Kristie, Brittany Miura'
		);
	});
	it('stays empty when the envelope already says who it is', () => {
		expect(r('Jonathan & Sabrina DiBacco', 'Jonathan', 'DiBacco')).toBe('');
		expect(r('Kim and Jennifer Kira', 'Kim and Jennifer', 'Kira')).toBe('');
		expect(r('José Núñez', 'jose', 'Nunez')).toBe('');
		expect(r('Schoen Family', 'Schoen', 'Family')).toBe('');
	});
	it('stays empty without a first name', () => {
		expect(r('The Smiths', '', 'Smith')).toBe('');
		expect(realName({ envelopeName: 'The Smiths', people: [] })).toBe('');
	});
	it('names everyone in the household', () => {
		const people = [
			{ first: 'Jonathan', last: 'DiBacco' },
			{ first: 'Sabrina', last: 'DiBacco' }
		];
		expect(realName({ envelopeName: 'The DiBacco Family', people })).toBe(
			'Jonathan & Sabrina DiBacco'
		);
		expect(realName({ envelopeName: 'Jonathan & Sabrina DiBacco', people })).toBe('');
		// The kids aren't on the envelope, so everyone is shown.
		expect(
			realName({
				envelopeName: 'Jonathan & Sabrina DiBacco',
				people: [...people, { first: 'Leo', last: 'DiBacco' }]
			})
		).toBe('Jonathan, Sabrina & Leo DiBacco');
	});
});
