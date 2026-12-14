import { describe, expect, it } from 'vitest';
import {
	describeEvent,
	diffRecipient,
	groupByYear,
	isReprint,
	readDetail,
	undoesCard
} from './history.js';

describe('diffRecipient', () => {
	it('records only fields that changed', () => {
		expect(
			diffRecipient(
				{ envelopeName: 'The Smiths', address1: '1 Oak St', city: 'Davis', tags: ['Family'] },
				{ envelopeName: 'The Smiths', address1: '9 Elm Rd', city: 'Davis', tags: ['Family'] }
			)
		).toEqual({ address1: ['1 Oak St', '9 Elm Rd'] });
	});

	it('ignores fields a partial update leaves out', () => {
		expect(diffRecipient({ address1: '1 Oak St', email: 'a@b.c' }, { address1: '1 Oak St' })).toBe(
			null
		);
	});

	it('compares tags as text and trims', () => {
		expect(diffRecipient({ tags: ['Family'] }, { tags: ['Family', 'Church'] })).toEqual({
			tags: ['Family', 'Family, Church']
		});
		expect(diffRecipient({ phone: '555' }, { phone: ' 555 ' })).toBe(null);
	});
});

describe('undoesCard', () => {
	const pending = { status: 'pending', round: null } as const;
	const delivered = { status: 'hand_delivered', round: null } as const;
	const mailed = { status: 'mailed', round: 1 } as const;
	const at = new Date('2026-12-14T10:00:00Z');
	const soon = new Date('2026-12-14T10:05:00Z');
	const prev = { from: pending, to: delivered, by: 'a', at };

	it('spots a change undone straight away', () => {
		expect(undoesCard(prev, { from: delivered, to: pending, by: 'a', at: soon })).toBe(true);
	});

	it('keeps real next steps, other people, and later changes', () => {
		expect(undoesCard(prev, { from: delivered, to: mailed, by: 'a', at: soon })).toBe(false);
		expect(undoesCard(prev, { from: delivered, to: pending, by: 'b', at: soon })).toBe(false);
		expect(
			undoesCard(prev, {
				from: delivered,
				to: pending,
				by: 'a',
				at: new Date('2026-12-14T11:00:00Z')
			})
		).toBe(false);
		expect(undoesCard(undefined, { from: pending, to: delivered, by: 'a', at })).toBe(false);
	});
});

describe('describeEvent', () => {
	it('shows a full old and new address', () => {
		const d = describeEvent(
			{
				kind: 'changed',
				source: 'photo',
				changes: { address1: ['1 Oak St', '9 Elm Rd'], zip: ['95616', '95618'] }
			},
			{ address1: '9 Elm Rd', city: 'Davis', state: 'CA', zip: '95618' }
		);
		expect(d.title).toBe('Changed address');
		expect(d.source).toBe('from a photo');
		expect(d.lines).toEqual([
			{ label: 'Address', before: '1 Oak St, Davis, CA 95616', after: '9 Elm Rd, Davis, CA 95618' }
		]);
	});

	it('records who is in the household', () => {
		const changes = diffRecipient(
			{ people: [{ first: 'Jon & Sabrina', last: 'DiBacco' }] },
			{
				people: [
					{ first: 'Jon', last: 'DiBacco' },
					{ first: 'Sabrina', last: 'DiBacco' }
				]
			}
		);
		expect(changes).toEqual({
			people: ['Jon & Sabrina DiBacco', 'Jon DiBacco, Sabrina DiBacco']
		});
		const d = describeEvent({ kind: 'changed', source: 'app', changes: changes! });
		expect(d.title).toBe('Changed name');
		expect(d.lines).toEqual([
			{ label: 'People', before: 'Jon & Sabrina DiBacco', after: 'Jon DiBacco, Sabrina DiBacco' }
		]);
	});

	it('names everything that changed', () => {
		const d = describeEvent({
			kind: 'changed',
			source: 'app',
			changes: { lastName: ['Smith', 'Jones'], phone: ['', '555'], tags: ['', 'Church'] }
		});
		expect(d.title).toBe('Changed name, phone and tags');
	});

	it('describes card changes', () => {
		const pending = { status: 'pending', round: null } as const;
		expect(
			describeEvent({ kind: 'card', from: pending, to: { status: 'to_mail', round: 2 } }).title
		).toBe('Put in print round 2');
		expect(
			describeEvent({
				kind: 'card',
				from: { status: 'mailed', round: 2 },
				to: { status: 'returned', round: 2 }
			})
		).toEqual({ title: 'Mail came back', lines: [], source: '' });
		expect(
			describeEvent({ kind: 'card', from: { status: 'hand_delivered', round: null }, to: pending })
				.title
		).toBe('Marked not sent (was hand delivered)');
		expect(
			describeEvent({
				kind: 'card',
				from: { status: 'to_mail', round: 1 },
				to: { status: 'to_mail', round: 3 }
			}).title
		).toBe('Moved to print round 3');
		expect(
			describeEvent({ kind: 'card', from: pending, to: { status: 'hand_delivered', round: null } })
				.title
		).toBe('Hand delivered');
	});
});

describe('readDetail', () => {
	it('adds the kind and survives bad JSON', () => {
		expect(readDetail('created', '{"source":"import"}')).toEqual({
			kind: 'created',
			source: 'import'
		});
		expect(readDetail('archived', 'nope')).toEqual({ kind: 'archived' });
	});
});

describe('groupByYear', () => {
	it('puts the newest year and event first', () => {
		const e = (id: number, year: number, at: number) => ({ id, year, at });
		expect(groupByYear([e(1, 2025, 1), e(2, 2026, 3), e(3, 2026, 5), e(4, 2025, 2)])).toEqual([
			{ year: 2026, events: [e(3, 2026, 5), e(2, 2026, 3)] },
			{ year: 2025, events: [e(4, 2025, 2), e(1, 2025, 1)] }
		]);
	});
});

describe('printed envelopes', () => {
	it('names a reprint and the round, and marks a one-off', () => {
		expect(describeEvent({ kind: 'printed', reprint: true, single: true, round: 2 })).toMatchObject(
			{ title: 'Reprinted envelope (round 2)', source: 'on its own' }
		);
		expect(
			describeEvent({ kind: 'printed', reprint: false, single: false, round: null })
		).toMatchObject({ title: 'Printed envelope', source: '' });
	});

	it('counts as a reprint after an earlier print or once mailed', () => {
		expect(isReprint(false, 'to_mail')).toBe(false);
		expect(isReprint(false, undefined)).toBe(false);
		expect(isReprint(true, 'to_mail')).toBe(true);
		expect(isReprint(false, 'mailed')).toBe(true);
	});
});
