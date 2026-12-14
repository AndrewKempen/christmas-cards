import { describe, expect, it } from 'vitest';
import { buildLink, prFromSubject } from './info.js';

describe('prFromSubject', () => {
	it('reads merge commits and squash merges', () => {
		expect(prFromSubject('Merge pull request #19 from AndrewKempen/claude/x')).toBe(19);
		expect(prFromSubject('Show the deployed version (#20)')).toBe(20);
	});
	it('ignores other commits', () => {
		expect(prFromSubject('Find the H / round column')).toBe(null);
		expect(prFromSubject('Fix #12 in the list')).toBe(null);
	});
});

describe('buildLink', () => {
	const base = { subject: '', builtAt: '' };
	it('links the PR, else the commit, else nothing', () => {
		expect(buildLink({ ...base, sha: 'abc', pr: 19 })).toMatch(/\/pull\/19$/);
		expect(buildLink({ ...base, sha: 'abc', pr: null })).toMatch(/\/commit\/abc$/);
		expect(buildLink({ ...base, sha: '', pr: null })).toBe(null);
	});
});
