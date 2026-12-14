import { describe, expect, it } from 'vitest';
import {
	findExisting,
	matchKey,
	normaliseZip,
	parseDelimitedText,
	parseSheet,
	possibleDuplicate,
	importedPeople
} from './spreadsheet.js';

const HEADER = [
	'Print Round',
	'First Name',
	'Last Name',
	'Name to be Printed on Envelope',
	'Street Address',
	'Street Address (line 2)',
	'City',
	'State',
	'Zip Code',
	'Country',
	'Email Address',
	'Phone Number'
];

describe('parseSheet', () => {
	it('maps the family spreadsheet headers', () => {
		const result = parseSheet([
			HEADER,
			[
				2,
				'Jane',
				'Smith',
				'The Smith Family',
				'1 Main St',
				'Apt 4',
				'Boston',
				'MA',
				2134,
				'USA',
				'jane@example.com',
				'555-1234'
			]
		]);
		expect(result.unmappedHeaders).toEqual([]);
		expect(Object.keys(result.mapping)).toHaveLength(12);
		const [row] = result.rows;
		expect(row.sourceRow).toBe(2);
		expect(row.printRound).toBe(2);
		expect(row.errors).toEqual([]);
		expect(row.warnings).toEqual([]);
		expect(row.recipient).toMatchObject({
			envelopeName: 'The Smith Family',
			address2: 'Apt 4',
			zip: '02134',
			phone: '555-1234'
		});
	});

	it('falls back to first and last name and skips blank rows', () => {
		const result = parseSheet([
			HEADER,
			[],
			['', 'Bob', 'Jones', '', '', '', '', '', '', '', '', '']
		]);
		expect(result.rows).toHaveLength(1);
		expect(result.rows[0].sourceRow).toBe(3);
		expect(result.rows[0].recipient.envelopeName).toBe('Bob Jones');
		expect(result.rows[0].warnings[0]).toMatch(/using "Bob Jones"/);
		expect(result.rows[0].warnings[1]).toMatch(/No mailing address/);
	});

	it('flags rows with no name at all and bad rounds', () => {
		const result = parseSheet([
			HEADER,
			['first', '', '', '', '1 Main St', '', 'Boston', 'MA', '02134', '', '', '']
		]);
		expect(result.rows[0].errors).toEqual(['No name for the envelope']);
		expect(result.rows[0].warnings).toContain('Print round "first" isn\'t a whole number');
	});

	it('reports partial addresses', () => {
		const result = parseSheet([
			HEADER,
			['', '', '', 'A', '1 Main St', '', '', 'MA', '', '', '', '']
		]);
		expect(result.rows[0].warnings).toEqual(['Address is missing city, zip']);
	});
});

describe('normaliseZip', () => {
	it('restores leading zeros and formats zip+4 for US addresses only', () => {
		expect(normaliseZip('2134', '')).toBe('02134');
		expect(normaliseZip('021341234', 'United States')).toBe('02134-1234');
		expect(normaliseZip('2000', 'Australia')).toBe('2000');
	});
});

describe('parseDelimitedText', () => {
	it('parses tab separated text pasted from Excel', () => {
		expect(parseDelimitedText('a\tb\r\n1\t2\n')).toEqual([
			['a', 'b'],
			['1', '2']
		]);
	});
	it('parses quoted CSV', () => {
		expect(parseDelimitedText('name,addr\n"Smith, J","1 ""Main"" St"')).toEqual([
			['name', 'addr'],
			['Smith, J', '1 "Main" St']
		]);
	});
});

describe('matchKey', () => {
	it('ignores case and punctuation', () => {
		expect(matchKey({ envelopeName: 'The Smiths', address1: '1 Main St.' })).toBe(
			matchKey({ envelopeName: 'the smiths', address1: '1 main st' })
		);
	});
});

describe('findExisting', () => {
	const people = [
		{
			id: 'a',
			envelopeName: 'Junko Kubo',
			address1: '2004 Farrell Ave',
			people: [{ first: 'Junko', last: 'Kubo' }]
		},
		{
			id: 'b',
			envelopeName: 'Lauren Conroy',
			address1: '',
			people: [{ first: 'Lauren', last: 'Conroy' }]
		},
		{
			id: 'c',
			envelopeName: 'The Chang Family',
			address1: '1 A St',
			people: [{ first: 'Daniel', last: 'Chang' }]
		},
		{
			id: 'd',
			envelopeName: 'The Chang Family',
			address1: '2 B St',
			people: [{ first: 'Winston', last: 'Chang' }]
		}
	];
	it('matches name and street', () => {
		expect(
			findExisting(people, { envelopeName: 'the chang family', address1: '2 B St.' })?.id
		).toBe('d');
	});
	it('matches by name when the row has no street', () => {
		expect(findExisting(people, { envelopeName: 'Junko Kubo', address1: '' })?.id).toBe('a');
	});
	it('matches by name when the person has no street yet', () => {
		expect(findExisting(people, { envelopeName: 'Lauren Conroy', address1: '9 C St' })?.id).toBe(
			'b'
		);
	});
	it('does not guess between people sharing a name', () => {
		expect(
			findExisting(people, { envelopeName: 'The Chang Family', address1: '' })
		).toBeUndefined();
	});
	it('treats a different street as a different household', () => {
		expect(
			findExisting(people, { envelopeName: 'Junko Kubo', address1: '5 D St' })
		).toBeUndefined();
	});
});

describe('possibleDuplicate', () => {
	const people = [
		{
			id: 'a',
			envelopeName: 'The DiBacco Family',
			address1: '',
			people: [{ first: 'Jonathan', last: 'DiBacco' }]
		},
		{
			id: 'b',
			envelopeName: 'The DiBacco Family',
			address1: '',
			people: [{ first: 'Angelica', last: 'DiBacco' }]
		}
	];
	it('spots the same household under another name', () => {
		expect(
			possibleDuplicate(people, { people: [{ first: 'Jonathan & Sabrina', last: 'DiBacco' }] })?.id
		).toBe('a');
	});
	it('ignores other people with the same last name', () => {
		expect(
			possibleDuplicate(people, { people: [{ first: 'Sabrina', last: 'DiBacco' }] })
		).toBeUndefined();
	});
});

describe('Print Round column', () => {
	const row = (round: string | number) =>
		parseSheet([HEADER, [round, 'Jane', 'Smith', 'Jane Smith', '', '', '', '', '', '', '', '']])
			.rows[0];
	it('reads an H as hand delivered', () => {
		for (const h of ['H', 'h', ' H ', 'HD', 'Hand delivered']) {
			const r = row(h);
			expect(r.handDelivered).toBe(true);
			expect(r.printRound).toBeNull();
			expect(r.warnings.some((w) => w.includes('whole number'))).toBe(false);
		}
	});
	it('still reads numbered rounds', () => {
		expect(row(2)).toMatchObject({ printRound: 2, handDelivered: false });
	});
});

describe('importedPeople', () => {
	const p = (first: string, last: string) => ({ first, last });
	it('fills in a household with no one yet', () => {
		expect(importedPeople([], [p('Ann', 'Lee')])).toEqual([p('Ann', 'Lee')]);
	});
	it('updates a single person, keeping names the sheet leaves blank', () => {
		expect(importedPeople([p('Ann', 'Lee')], [p('Annie', '')])).toEqual([p('Annie', 'Lee')]);
		expect(importedPeople([p('Ann', 'Lee')], [p('Ann', 'Lee')])).toBeNull();
	});
	it('leaves a household with several people alone', () => {
		expect(
			importedPeople(
				[p('Jon', 'DiBacco'), p('Sabrina', 'DiBacco')],
				[p('Jon & Sabrina', 'DiBacco')]
			)
		).toBeNull();
	});
	it('does nothing without names in the sheet', () => {
		expect(importedPeople([p('Ann', 'Lee')], [])).toBeNull();
	});
});

describe('Print Round column without its header', () => {
	it('finds a blank-headed column of H and round numbers', () => {
		const header = ['', ...HEADER.slice(1)];
		const r = parseSheet([
			header,
			['H', 'Jane', 'Smith', 'Jane Smith', '', '', '', '', '', '', '', ''],
			[2, 'Bob', 'Jones', 'Bob Jones', '', '', '', '', '', '', '', ''],
			['', 'Al', 'Lee', 'Al Lee', '', '', '', '', '', '', '', '']
		]);
		expect(r.rows.map((x) => [x.handDelivered, x.printRound])).toEqual([
			[true, null],
			[false, 2],
			[false, null]
		]);
	});
	it('finds it under an unrecognised header', () => {
		const header = ['Delivered?', ...HEADER.slice(1)];
		const r = parseSheet([
			header,
			['h', 'Jane', 'Smith', 'Jane Smith', '', '', '', '', '', '', '', '']
		]);
		expect(r.rows[0].handDelivered).toBe(true);
		expect(r.unmappedHeaders).not.toContain('Delivered?');
	});
});
