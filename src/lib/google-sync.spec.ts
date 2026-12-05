import { describe, expect, it } from 'vitest';
import {
	applyToPerson,
	buildPlan,
	diffValues,
	emptyValues,
	mergeValues,
	personToValues,
	valuesToNewPerson,
	type ContactRecord,
	type GPerson,
	type RecipientRecord,
	type SyncValues
} from './google-sync.js';

const v = (over: Partial<SyncValues>): SyncValues => ({ ...emptyValues(), ...over });

const smith = v({
	envelopeName: 'John & Jane Smith',
	firstName: 'John',
	lastName: 'Smith',
	address1: '1 Main St',
	city: 'Boston',
	state: 'MA',
	zip: '02134',
	email: 'john@example.com',
	phone: '(617) 555-1234'
});

const person: GPerson = {
	resourceName: 'people/c1',
	etag: 'e1',
	names: [{ displayName: 'John Smith', givenName: 'John', familyName: 'Smith' }],
	emailAddresses: [
		{ value: 'work@example.com', type: 'work' },
		{ value: 'john@example.com', metadata: { primary: true } }
	],
	phoneNumbers: [{ value: '+1 617-555-1234' }],
	addresses: [
		{ type: 'work', streetAddress: '9 Office Rd', city: 'Cambridge' },
		{
			type: 'home',
			streetAddress: '1 Main St',
			city: 'Boston',
			region: 'MA',
			postalCode: '02134',
			countryCode: 'US',
			formattedValue: '1 Main St\nBoston, MA 02134'
		}
	],
	userDefined: [{ key: 'Envelope name', value: 'John & Jane Smith' }]
};

describe('personToValues', () => {
	it('reads the primary email, home address and envelope name', () => {
		expect(personToValues(person)).toEqual({ ...smith, phone: '+1 617-555-1234' });
	});

	it('splits a two-line street and falls back to the name for the envelope', () => {
		const values = personToValues({
			names: [{ givenName: 'Ann', familyName: 'Lee' }],
			addresses: [{ streetAddress: '5 Elm St\nApt 2', extendedAddress: 'Rear', city: 'Troy' }]
		});
		expect(values).toMatchObject({
			envelopeName: 'Ann Lee',
			address1: '5 Elm St',
			address2: 'Apt 2, Rear'
		});
	});
});

describe('applyToPerson', () => {
	it('changes only the chosen fields and keeps other entries', () => {
		const updated = applyToPerson(
			person,
			{ ...smith, email: 'new@example.com', address1: '2 Main St', state: 'MA' },
			['email', 'address1']
		);
		expect(updated.emailAddresses).toEqual([
			{ value: 'work@example.com', type: 'work' },
			{ value: 'new@example.com', metadata: { primary: true } }
		]);
		expect(updated.addresses?.[0]).toEqual(person.addresses?.[0]);
		expect(updated.addresses?.[1]).toMatchObject({ streetAddress: '2 Main St', city: 'Boston' });
		expect(updated.addresses?.[1].formattedValue).toBeUndefined();
		expect(updated.etag).toBe('e1');
		// Unchanged fields come back as they were.
		expect(updated.phoneNumbers).toEqual(person.phoneNumbers);
		expect(person.emailAddresses?.[1].value).toBe('john@example.com');
	});

	it('drops the envelope custom field when it just repeats the name', () => {
		const updated = applyToPerson(person, { ...smith, envelopeName: 'John Smith' }, [
			'envelopeName'
		]);
		expect(updated.userDefined).toEqual([]);
	});

	it('removes an emptied phone number', () => {
		expect(applyToPerson(person, { ...smith, phone: '' }, ['phone']).phoneNumbers).toEqual([]);
	});
});

describe('valuesToNewPerson', () => {
	it('uses the envelope name as the name when there is no first or last name', () => {
		const p = valuesToNewPerson(v({ envelopeName: 'The Smith Family', city: 'Troy' }));
		expect(p.names).toEqual([{ givenName: 'The Smith Family' }]);
		expect(p.userDefined).toEqual([]);
		expect(p.addresses).toEqual([
			{
				type: 'home',
				streetAddress: '',
				extendedAddress: '',
				city: 'Troy',
				region: '',
				postalCode: '',
				country: ''
			}
		]);
		// Reading it back gives no differences.
		const back = personToValues(p);
		expect(diffValues(v({ envelopeName: 'The Smith Family', city: 'Troy' }), back, null)).toEqual(
			[]
		);
	});

	it('round-trips a full recipient', () => {
		const back = personToValues(valuesToNewPerson(smith));
		expect(diffValues(smith, back, null)).toEqual([]);
	});
});

describe('diffValues', () => {
	it('ignores formatting differences', () => {
		const google = {
			...smith,
			phone: '+1 617 555 1234',
			email: 'JOHN@example.com',
			country: 'USA'
		};
		expect(diffValues(smith, google, null)).toEqual([]);
	});

	it('fills blanks on a first sync and flags real conflicts', () => {
		const google = { ...smith, phone: '', city: 'Brookline' };
		const diffs = diffValues({ ...smith, email: '' }, google, null);
		expect(diffs).toEqual([
			{ field: 'city', app: 'Boston', google: 'Brookline', suggested: 'app', conflict: true },
			{ field: 'email', app: '', google: 'john@example.com', suggested: 'google', conflict: false },
			{ field: 'phone', app: '(617) 555-1234', google: '', suggested: 'app', conflict: false }
		]);
	});

	it('takes the side that changed since the last sync', () => {
		const app = { ...smith, city: 'Salem' };
		const google = { ...smith, zip: '02135', email: 'x@example.com' };
		const base = { ...smith, email: 'y@example.com' };
		expect(diffValues(app, google, base)).toEqual([
			{ field: 'city', app: 'Salem', google: 'Boston', suggested: 'app', conflict: false },
			{ field: 'zip', app: '02134', google: '02135', suggested: 'google', conflict: false },
			{
				field: 'email',
				app: 'john@example.com',
				google: 'x@example.com',
				suggested: 'app',
				conflict: true
			}
		]);
	});
});

describe('mergeValues', () => {
	it('applies the chosen side per field', () => {
		const google = { ...smith, city: 'Brookline', phone: '' };
		const diffs = diffValues(smith, google, null);
		const { merged, toApp, toGoogle } = mergeValues(smith, google, diffs, { city: 'google' });
		expect(merged.city).toBe('Brookline');
		expect(merged.phone).toBe(smith.phone);
		expect(toApp).toEqual(['city']);
		expect(toGoogle).toEqual(['phone']);
	});
});

describe('buildPlan', () => {
	const rec = (id: string, values: SyncValues, archived = false): RecipientRecord => ({
		id,
		archived,
		version: '1',
		values
	});
	const contact = (rn: string, values: SyncValues): ContactRecord => ({
		resourceName: rn,
		etag: 'e',
		displayName: values.envelopeName,
		values
	});

	it('links, matches and lists the leftovers', () => {
		const jones = v({
			envelopeName: 'The Joneses',
			lastName: 'Jones',
			zip: '10001',
			firstName: 'Bo'
		});
		const plan = buildPlan(
			[
				rec('r1', smith),
				rec('r2', jones),
				rec('r3', v({ envelopeName: 'Aunt May', email: 'may@example.com' })),
				rec('r4', v({ envelopeName: 'Old Friend' }), true)
			],
			[
				contact('people/1', smith),
				contact('people/2', { ...jones, firstName: 'Robert', envelopeName: 'Robert Jones' }),
				contact('people/3', v({ envelopeName: 'Cousin Al', firstName: 'Al' })),
				contact('people/4', v({ envelopeName: 'Old Friend' }))
			],
			[{ recipientId: 'r1', resourceName: 'people/1', base: smith }]
		);
		expect(plan.inSync).toBe(1);
		expect(plan.items.map((i) => [i.kind, i.id])).toEqual([
			['pair', 'p:r2'],
			['app', 'a:r3']
		]);
		// Archived recipients are left out, so their contact is free to link by hand.
		expect(plan.others.map((o) => o.resourceName)).toEqual(['people/3', 'people/4']);
	});

	it('notices a contact deleted in Google', () => {
		const plan = buildPlan(
			[rec('r2', v({ envelopeName: 'Gone' }))],
			[],
			[{ recipientId: 'r2', resourceName: 'people/9', base: null }]
		);
		expect(plan.items).toMatchObject([{ id: 'a:r2', actions: ['skip', 'create', 'link'] }]);
	});
});

describe('envelope names', () => {
	it("prefers the app's envelope name over a contact's plain name on a first sync", () => {
		const google = { ...smith, envelopeName: 'John Smith' };
		expect(diffValues(smith, google, null)).toEqual([
			{
				field: 'envelopeName',
				app: 'John & Jane Smith',
				google: 'John Smith',
				suggested: 'app',
				conflict: false
			}
		]);
	});
});
