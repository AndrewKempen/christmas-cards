/**
 * Tags group recipients, e.g. "Family", "Church" or "Robotics". A recipient can have any number.
 * They're stored on the recipient as a JSON array of strings.
 */

export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

const tidy = (tag: string) => tag.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH).trim();

/** Trims, drops blanks and removes duplicates (ignoring case, keeping the first spelling). */
export const normaliseTags = (tags: readonly unknown[]): string[] => {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const raw of tags) {
		if (typeof raw !== 'string') continue;
		const tag = tidy(raw);
		const key = tag.toLowerCase();
		if (!tag || seen.has(key)) continue;
		seen.add(key);
		out.push(tag);
		if (out.length >= MAX_TAGS) break;
	}
	return out;
};

/** Splits a spreadsheet cell or typed text like "Family, Church" into tags. */
export const splitTags = (text: string): string[] => normaliseTags(text.split(/[,;\n]/));

/** Reads the stored JSON, tolerating anything odd so one bad row can't break the list. */
export const parseTags = (stored: string | null | undefined): string[] => {
	if (!stored) return [];
	try {
		const value: unknown = JSON.parse(stored);
		return Array.isArray(value) ? normaliseTags(value) : [];
	} catch {
		return [];
	}
};

export const serialiseTags = (tags: readonly string[]): string =>
	JSON.stringify(normaliseTags(tags));

/** Adds tags to an existing set, keeping the existing spelling when only the case differs. */
export const mergeTags = (current: readonly string[], added: readonly string[]): string[] =>
	normaliseTags([...current, ...added]);

export const removeTags = (current: readonly string[], removed: readonly string[]): string[] => {
	const drop = new Set(removed.map((t) => tidy(t).toLowerCase()));
	return normaliseTags(current).filter((t) => !drop.has(t.toLowerCase()));
};

export const sameTag = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();

/** Every tag in use, alphabetically, with how many recipients have it. */
export const tagCounts = (
	lists: readonly (readonly string[])[]
): { tag: string; count: number }[] => {
	const counts = new Map<string, { tag: string; count: number }>();
	for (const tags of lists) {
		for (const tag of tags) {
			const key = tag.toLowerCase();
			const entry = counts.get(key);
			if (entry) entry.count++;
			else counts.set(key, { tag, count: 1 });
		}
	}
	return [...counts.values()].sort((a, b) =>
		a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' })
	);
};
