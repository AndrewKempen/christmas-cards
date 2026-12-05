import { describe, expect, it } from 'vitest';
import { isStaleChunkError } from './stale-app.js';

describe('isStaleChunkError', () => {
	it('recognises the Chrome, Safari and Firefox messages', () => {
		for (const m of [
			'Failed to fetch dynamically imported module: https://cards.example.com/_app/immutable/chunks/BUG1QoMd.js',
			'Importing a module script failed.',
			'error loading dynamically imported module: https://x/y.js'
		])
			expect(isStaleChunkError(new TypeError(m))).toBe(true);
	});
	it('ignores other errors', () => {
		expect(isStaleChunkError(new Error('Invalid file'))).toBe(false);
		expect(isStaleChunkError('Failed to fetch dynamically imported module')).toBe(false);
	});
});
