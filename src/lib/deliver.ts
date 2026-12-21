import { fold } from './list.js';
import { peopleText, sortLastName, type Person } from './people.js';
import type { CardStatus } from './server/db/schema.js';
import { normaliseTags, sameTag } from './tags.js';

/** Someone as the hand-out page shows them. */
export type DeliverPerson = {
	id: string;
	envelopeName: string;
	people: Person[];
	city: string;
	hasAddress: boolean;
	status: CardStatus;
	printRound: number | null;
	tags: string[];
};

/** A change waiting to be saved. Every op is safe to send twice. */
export type DeliverOp =
	| { kind: 'set'; id: string; status: CardStatus; printRound: number | null }
	/** Quick add: a new person with only a name (and the tags being filtered on), already hand delivered. */
	| { kind: 'add'; id: string; name: string; tags?: string[] }
	/** Undo of a quick add. */
	| { kind: 'remove'; id: string };

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Turns a typed name into one person (first and last) so it sorts sensibly in the main list.
 * "The Smith Family" and "Smith Family" style names, and couples, are left as no one,
 * to be filled in on the edit page.
 */
export const splitName = (name: string): Person[] => {
	const words = name.trim().split(/\s+/).filter(Boolean);
	if (
		words.length < 2 ||
		/^the$/i.test(words[0]) ||
		/^(family|household|house)$/i.test(words.at(-1)!) ||
		name.includes('&') ||
		/ and /i.test(name)
	) {
		return [];
	}
	return [{ first: words.slice(0, -1).join(' '), last: words.at(-1)! }];
};

const compare = (a: string, b: string) =>
	a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** Name search: every typed word must appear; names starting with the first word come first. */
export const searchPeople = (people: DeliverPerson[], search: string): DeliverPerson[] => {
	const terms = fold(search).split(/\s+/).filter(Boolean);
	const sortName = (p: DeliverPerson) => sortLastName(p.people) || p.envelopeName;
	if (!terms.length) {
		return [...people].sort((a, b) => compare(sortName(a), sortName(b)));
	}
	const scored: { p: DeliverPerson; starts: boolean }[] = [];
	for (const p of people) {
		const words = fold([p.envelopeName, peopleText(p.people)].join(' '))
			.split(/[\s,&.'-]+/)
			.filter(Boolean);
		const haystack = words.join(' ');
		if (!terms.every((t) => haystack.includes(t))) continue;
		scored.push({ p, starts: words.some((w) => w.startsWith(terms[0])) });
	}
	return scored
		.sort((a, b) => Number(b.starts) - Number(a.starts) || compare(sortName(a.p), sortName(b.p)))
		.map((s) => s.p);
};

/** What the hand-out list is narrowed to. No tags means everyone. */
export type DeliverFilter = { tags: string[]; hideDelivered: boolean };

/** People with any of the chosen tags, leaving out those already handed out if asked. */
export const filterPeople = (people: DeliverPerson[], filter: DeliverFilter): DeliverPerson[] =>
	people.filter(
		(p) =>
			!(filter.hideDelivered && p.status === 'hand_delivered') &&
			(!filter.tags.length || p.tags.some((t) => filter.tags.some((f) => sameTag(t, f))))
	);

/** Reads a saved filter, tolerating anything odd. */
export const parseFilter = (v: unknown): DeliverFilter => {
	const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
	return {
		tags: Array.isArray(o.tags) ? normaliseTags(o.tags) : [],
		hideDelivered: o.hideDelivered === true
	};
};

/** Shows a change on screen before (or while) it saves. */
export const applyOp = (people: DeliverPerson[], op: DeliverOp): DeliverPerson[] => {
	if (op.kind === 'set') {
		return people.map((p) =>
			p.id === op.id ? { ...p, status: op.status, printRound: op.printRound } : p
		);
	}
	if (op.kind === 'remove') return people.filter((p) => p.id !== op.id);
	if (people.some((p) => p.id === op.id)) return people;
	return [
		...people,
		{
			id: op.id,
			envelopeName: op.name,
			people: splitName(op.name),
			city: '',
			hasAddress: false,
			status: 'hand_delivered',
			printRound: null,
			tags: op.tags ?? []
		}
	];
};

/**
 * Adds an op to the waiting list (not the one being sent), dropping ops it makes pointless,
 * so a flurry of taps and undos while offline sends only the end result.
 */
export const enqueue = (waiting: DeliverOp[], op: DeliverOp): DeliverOp[] => {
	if (op.kind === 'set') {
		return [...waiting.filter((w) => !(w.kind === 'set' && w.id === op.id)), op];
	}
	if (op.kind === 'remove') {
		const unsentAdd = waiting.some((w) => w.kind === 'add' && w.id === op.id);
		const rest = waiting.filter((w) => w.id !== op.id);
		return unsentAdd ? rest : [...rest, op];
	}
	return [...waiting, op];
};

/** Reads an op sent by the page. Returns null if it isn't one. */
export const parseOp = (
	v: unknown,
	isStatus: (s: unknown) => s is CardStatus
): DeliverOp | null => {
	if (!v || typeof v !== 'object') return null;
	const o = v as Record<string, unknown>;
	if (typeof o.id !== 'string' || !UUID.test(o.id)) return null;
	if (o.kind === 'set' && isStatus(o.status)) {
		const round = o.printRound;
		if (
			round !== null &&
			!(Number.isInteger(round) && (round as number) >= 1 && (round as number) <= 99)
		) {
			return null;
		}
		return { kind: 'set', id: o.id, status: o.status, printRound: round as number | null };
	}
	if (o.kind === 'add' && typeof o.name === 'string') {
		const name = o.name.trim().replace(/\s+/g, ' ').slice(0, 300);
		if (!name) return null;
		const tags = Array.isArray(o.tags) ? normaliseTags(o.tags) : [];
		return tags.length ? { kind: 'add', id: o.id, name, tags } : { kind: 'add', id: o.id, name };
	}
	if (o.kind === 'remove') return { kind: 'remove', id: o.id };
	return null;
};
