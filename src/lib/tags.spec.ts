import { describe, expect, it } from 'vitest';
import {
	mergeTags,
	normaliseTags,
	parseTags,
	removeTags,
	serialiseTags,
	splitTags,
	tagCounts
} from './tags.js';
import { filterRecipients, defaultQuery, NO_TAG, type ListRecipient } from './list.js';
import { parseSheet } from './import/spreadsheet.js';

describe('tags', () => {
	it('tidies, drops blanks and duplicates ignoring case', () => {
		expect(normaliseTags(['  Joy  Friend ', 'family', 'Family', '', 3])).toEqual([
			'Joy Friend',
			'family'
		]);
	});

	it('splits typed or spreadsheet text', () => {
		expect(splitTags('Family, Church; Robotics')).toEqual(['Family', 'Church', 'Robotics']);
		expect(splitTags('')).toEqual([]);
	});

	it('round-trips through storage and survives bad JSON', () => {
		expect(parseTags(serialiseTags(['Church', 'Work']))).toEqual(['Church', 'Work']);
		expect(parseTags('not json')).toEqual([]);
		expect(parseTags('{"a":1}')).toEqual([]);
		expect(parseTags('')).toEqual([]);
	});

	it('merges keeping the existing spelling, and removes ignoring case', () => {
		expect(mergeTags(['Family'], ['family', 'Church'])).toEqual(['Family', 'Church']);
		expect(removeTags(['Family', 'Church'], ['church'])).toEqual(['Family']);
	});

	it('counts tags across people', () => {
		expect(tagCounts([['Family'], ['family', 'Work'], []])).toEqual([
			{ tag: 'Family', count: 2 },
			{ tag: 'Work', count: 1 }
		]);
	});
});

describe('tag filter', () => {
	const person = (id: string, tags: string[]): ListRecipient => ({
		id,
		envelopeName: id,
		people: [{ first: '', last: id }],
		address1: '',
		address2: '',
		city: '',
		state: '',
		zip: '',
		country: '',
		status: 'pending',
		printRound: null,
		tags,
		updatedAt: 0
	});
	const people = [person('a', ['Family']), person('b', ['Church', 'Robotics']), person('c', [])];
	const ids = (q: Partial<typeof defaultQuery>) =>
		filterRecipients(people, { ...defaultQuery, ...q }).map((p) => p.id);

	it('filters by tag, ignoring case, or by no tag', () => {
		expect(ids({ tag: 'robotics' })).toEqual(['b']);
		expect(ids({ tag: NO_TAG })).toEqual(['c']);
		expect(ids({ tag: '' })).toEqual(['a', 'b', 'c']);
	});

	it('keeps the person being edited even when they stop matching', () => {
		expect(
			filterRecipients(people, { ...defaultQuery, tag: NO_TAG }, 'a').map((p) => p.id)
		).toEqual(['a', 'c']);
	});

	it('finds tags by search', () => {
		expect(ids({ search: 'church' })).toEqual(['b']);
	});
});

describe('Relation column on import', () => {
	it('reads it as tags', () => {
		const parsed = parseSheet([
			['Name to be Printed on Envelope', 'Relation'],
			['The Smiths', 'Family'],
			['Jo Lee', 'Church, Robotics'],
			['Sam Doe', '']
		]);
		expect(parsed.mapping.tags).toBe('Relation');
		expect(parsed.rows.map((r) => r.tags)).toEqual([['Family'], ['Church', 'Robotics'], []]);
	});
});
