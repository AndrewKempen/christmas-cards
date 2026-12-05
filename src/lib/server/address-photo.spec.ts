import { describe, expect, it } from 'vitest';
import { toResult } from './address-photo.js';

describe('toResult', () => {
	it('tidies a real Workers AI reply and drops a stray problem when addresses were found', () => {
		const r = toResult({
			problem: 'J. Smith, 9 Elm Rd, Newton, MA 02458',
			addresses: [
				{
					label: 'J. Smith',
					envelopeName: 'J. Smith',
					address1: '9 Elm Rd',
					address2: '',
					city: 'Newton',
					state: 'MA',
					zip: '2458',
					country: 'USA'
				}
			]
		});
		expect(r.problem).toBe('');
		expect(r.addresses[0]).toMatchObject({ zip: '02458', country: '', unsure: [] });
	});

	it('keeps the reason when nothing could be read', () => {
		expect(toResult({ addresses: [], problem: 'Too blurry' })).toEqual({
			addresses: [],
			problem: 'Too blurry'
		});
	});
});
