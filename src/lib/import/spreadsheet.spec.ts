import { describe, expect, it } from 'vitest';
import { matchKey, normaliseZip, parseDelimitedText, parseSheet } from './spreadsheet.js';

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
