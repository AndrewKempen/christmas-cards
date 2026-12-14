import { describe, expect, it } from 'vitest';
import { isCardStatus } from './server/cards.js';
import {
	applyOp,
	enqueue,
	parseOp,
	searchPeople,
	splitName,
	type DeliverOp,
	type DeliverPerson
} from './deliver.js';

const id1 = '11111111-1111-4111-8111-111111111111';
const id2 = '22222222-2222-4222-8222-222222222222';

const person = (over: Partial<DeliverPerson>): DeliverPerson => ({
	id: id1,
	envelopeName: '',
	firstName: '',
	lastName: '',
	city: '',
	hasAddress: true,
	status: 'pending',
	printRound: null,
	...over
});

describe('splitName', () => {
	it('leaves a family name whole', () => {
		expect(splitName('Schoen Family')).toEqual({ firstName: '', lastName: '' });
	});
	it('splits a simple name', () => {
		expect(splitName('Mary Ann Jones')).toEqual({ firstName: 'Mary Ann', lastName: 'Jones' });
	});
	it('leaves family and couple names whole', () => {
		expect(splitName('The Smith Family')).toEqual({ firstName: '', lastName: '' });
		expect(splitName('Bob & Sue Lee')).toEqual({ firstName: '', lastName: '' });
		expect(splitName('Cher')).toEqual({ firstName: '', lastName: '' });
	});
});

describe('searchPeople', () => {
	const people = [
		person({ id: 'a', envelopeName: 'The Smith Family', lastName: 'Smith' }),
		person({ id: 'b', envelopeName: 'Jo Blacksmith', firstName: 'Jo', lastName: 'Blacksmith' }),
		person({ id: 'c', envelopeName: 'Zoë Adams', firstName: 'Zoë', lastName: 'Adams' })
	];
	it('sorts everyone by last name with no search', () => {
		expect(searchPeople(people, '').map((p) => p.id)).toEqual(['c', 'b', 'a']);
	});
	it('puts names starting with the search first', () => {
		expect(searchPeople(people, 'smi').map((p) => p.id)).toEqual(['a', 'b']);
	});
	it('ignores accents and case', () => {
		expect(searchPeople(people, 'ZOE').map((p) => p.id)).toEqual(['c']);
	});
	it('needs every word', () => {
		expect(searchPeople(people, 'jo black').map((p) => p.id)).toEqual(['b']);
		expect(searchPeople(people, 'jo adams')).toEqual([]);
	});
});

describe('applyOp', () => {
	const base = [person({ envelopeName: 'Ann Lee', status: 'to_mail', printRound: 2 })];
	it('sets status and round', () => {
		const [p] = applyOp(base, { kind: 'set', id: id1, status: 'hand_delivered', printRound: null });
		expect(p).toMatchObject({ status: 'hand_delivered', printRound: null });
	});
	it('adds a name-only person as handed out, once', () => {
		const op: DeliverOp = { kind: 'add', id: id2, name: 'New Person' };
		const added = applyOp(applyOp(base, op), op);
		expect(added).toHaveLength(2);
		expect(added[1]).toMatchObject({
			envelopeName: 'New Person',
			lastName: 'Person',
			hasAddress: false,
			status: 'hand_delivered'
		});
	});
	it('removes', () => {
		expect(applyOp(base, { kind: 'remove', id: id1 })).toEqual([]);
	});
});

describe('enqueue', () => {
	const mark: DeliverOp = { kind: 'set', id: id1, status: 'hand_delivered', printRound: null };
	const unmark: DeliverOp = { kind: 'set', id: id1, status: 'pending', printRound: null };
	it('keeps only the latest status per person', () => {
		expect(enqueue([mark], unmark)).toEqual([unmark]);
	});
	it('cancels an unsent add when it is undone', () => {
		const add: DeliverOp = { kind: 'add', id: id2, name: 'X' };
		expect(enqueue([mark, add], { kind: 'remove', id: id2 })).toEqual([mark]);
	});
	it('sends a remove when the add already went out', () => {
		expect(enqueue([], { kind: 'remove', id: id2 })).toEqual([{ kind: 'remove', id: id2 }]);
	});
});

describe('parseOp', () => {
	it('accepts valid ops and tidies names', () => {
		expect(parseOp({ kind: 'add', id: id1, name: '  Ann   Lee ' }, isCardStatus)).toEqual({
			kind: 'add',
			id: id1,
			name: 'Ann Lee'
		});
		expect(
			parseOp({ kind: 'set', id: id1, status: 'to_mail', printRound: 3 }, isCardStatus)
		).toEqual({ kind: 'set', id: id1, status: 'to_mail', printRound: 3 });
	});
	it('rejects bad input', () => {
		expect(parseOp({ kind: 'add', id: 'nope', name: 'A' }, isCardStatus)).toBeNull();
		expect(parseOp({ kind: 'add', id: id1, name: '  ' }, isCardStatus)).toBeNull();
		expect(parseOp({ kind: 'set', id: id1, status: 'lost' }, isCardStatus)).toBeNull();
		expect(
			parseOp({ kind: 'set', id: id1, status: 'to_mail', printRound: 0 }, isCardStatus)
		).toBeNull();
		expect(parseOp(null, isCardStatus)).toBeNull();
	});
});
