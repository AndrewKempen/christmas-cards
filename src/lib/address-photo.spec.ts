import { describe, expect, it } from 'vitest';
import { diffAddress, readAddressForm, tidyAddress, type FoundAddress } from './address-photo.js';

const current = {
	envelopeName: 'The Smith Family',
	address1: '12 Oak St',
	address2: 'Apt 4',
	city: 'Boston',
	state: 'MA',
	zip: '02134',
	country: ''
};
const found = (a: Partial<FoundAddress>): FoundAddress => ({
	...tidyAddress(a),
	label: 'Return address',
	unsure: [],
	...a
});

describe('tidyAddress', () => {
	it('blanks USA and fixes zip and state', () => {
		expect(tidyAddress({ country: 'U.S.A.', zip: '2134', state: 'ma.' })).toMatchObject({
			country: '',
			zip: '02134',
			state: 'MA'
		});
	});
	it('keeps foreign countries as written', () => {
		expect(tidyAddress({ country: 'Canada', state: 'on', zip: 'K1A 0B1' })).toMatchObject({
			country: 'Canada',
			state: 'on',
			zip: 'K1A 0B1'
		});
	});
});

describe('diffAddress', () => {
	it('ticks a new street and clears the old apartment', () => {
		const rows = diffAddress(
			current,
			found({
				envelopeName: 'Smiths',
				address1: '9 Elm Rd',
				city: 'Newton',
				state: 'MA',
				zip: '02458'
			})
		);
		const by = Object.fromEntries(rows.map((r) => [r.field, r]));
		expect(by.address1).toMatchObject({ changed: true, suggested: true, proposed: '9 Elm Rd' });
		expect(by.address2).toMatchObject({ changed: true, suggested: true, proposed: '' });
		expect(by.state.changed).toBe(false);
		// A differently written name is shown but not ticked
		expect(by.envelopeName).toMatchObject({ changed: true, suggested: false });
	});

	it('ignores case and punctuation differences, and keeps fields the photo left blank', () => {
		const rows = diffAddress(current, found({ address1: '12 oak st.', city: 'BOSTON' }));
		expect(rows.filter((r) => r.changed)).toEqual([]);
	});

	it('suggests the name when there is none yet', () => {
		const rows = diffAddress({ ...current, envelopeName: '' }, found({ envelopeName: 'Jo Lee' }));
		expect(rows.find((r) => r.field === 'envelopeName')).toMatchObject({ suggested: true });
	});
});

describe('readAddressForm', () => {
	it('reads only address fields and never blanks the name', () => {
		const form = new FormData();
		form.set('zip', '2458');
		form.set('envelopeName', '');
		form.set('notes', 'x');
		expect(readAddressForm(form)).toEqual({ zip: '02458' });
	});
});
