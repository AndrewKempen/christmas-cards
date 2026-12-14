import { describe, expect, it } from 'vitest';
import {
	formatPeople,
	normalisePeople,
	parsePeople,
	serialisePeople,
	sortLastName
} from './people.js';

const p = (first: string, last: string) => ({ first, last });

describe('formatPeople', () => {
	it('shares a last name between people next to each other', () => {
		expect(formatPeople([p('Jonathan', 'DiBacco'), p('Sabrina', 'DiBacco')])).toBe(
			'Jonathan & Sabrina DiBacco'
		);
		expect(formatPeople([p('Todd', 'Miura'), p('Kristie', 'Miura'), p('Brittany', 'miura')])).toBe(
			'Todd, Kristie & Brittany Miura'
		);
	});
	it('joins people with different last names', () => {
		expect(formatPeople([p('Ann', 'Lee'), p('Bob', 'Smith')])).toBe('Ann Lee & Bob Smith');
		expect(formatPeople([p('Ann', 'Lee'), p('Bob', 'Smith'), p('Cara', 'Smith')])).toBe(
			'Ann Lee, Bob & Cara Smith'
		);
	});
	it('handles one person and missing names', () => {
		expect(formatPeople([p('Cher', '')])).toBe('Cher');
		expect(formatPeople([p('', 'Smith')])).toBe('Smith');
		expect(formatPeople([])).toBe('');
	});
});

describe('stored people', () => {
	it('round-trips and tidies', () => {
		const stored = serialisePeople([p('  Ann ', 'Lee'), p('', ''), p('Bob', '')]);
		expect(parsePeople(stored)).toEqual([p('Ann', 'Lee'), p('Bob', '')]);
	});
	it('tolerates bad data', () => {
		expect(parsePeople('nope')).toEqual([]);
		expect(parsePeople('{"first":"A"}')).toEqual([]);
		expect(parsePeople(null)).toEqual([]);
		expect(normalisePeople([null, 'x', { first: 3, last: 'Lee' }])).toEqual([p('', 'Lee')]);
	});
	it('sorts by the first last name there is', () => {
		expect(sortLastName([p('Cher', ''), p('Ann', 'Lee')])).toBe('Lee');
		expect(sortLastName([])).toBe('');
	});
});
