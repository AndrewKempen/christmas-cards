import { describe, expect, it } from 'vitest';
import { isNetworkError } from './signed-out.js';

describe('isNetworkError', () => {
	it('matches the errors browsers throw for a blocked or failed fetch', () => {
		expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true); // Chrome
		expect(isNetworkError(new TypeError('Load failed'))).toBe(true); // Safari
		expect(isNetworkError(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(
			true
		); // Firefox
	});
	it('ignores ordinary bugs', () => {
		expect(isNetworkError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(
			false
		);
		expect(isNetworkError(new Error('Failed to fetch'))).toBe(false);
	});
});
