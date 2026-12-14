import type { CardStatus, EventKind } from '#lib/server/db/schema.js';
import type { Person } from '#lib/people.js';
import { formatAddress, statusLabels } from '#lib/season.js';

/** Where a change came from, shown beside each event. */
export type EventSource = 'app' | 'import' | 'photo' | 'hand-out' | 'google' | 'history';

export type CardState = { status: CardStatus; round: number | null };

/** Reads a stored event's JSON detail. */
export const readDetail = (kind: EventKind, json: string): EventDetail => {
	let parsed: unknown = {};
	try {
		parsed = JSON.parse(json);
	} catch {
		// Leave it empty; the timeline still shows the kind of event.
	}
	return { ...(parsed && typeof parsed === 'object' ? parsed : {}), kind } as EventDetail;
};

/** Field name -> [before, after]. Tags are stored as comma-separated text. */
export type FieldChanges = Record<string, [string, string]>;

export type EventDetail =
	| { kind: 'created'; source: EventSource }
	| { kind: 'changed'; source: EventSource; changes: FieldChanges }
	| { kind: 'card'; source?: EventSource; from: CardState; to: CardState }
	| { kind: 'archived' }
	| { kind: 'restored' }
	/** Another entry for the same person was folded into this one. */
	| { kind: 'merged'; name: string }
	/**
	 * An envelope was sent to the printer. `reprint` when one was printed for them
	 * earlier in the season (or they were already marked mailed). `single` when it was
	 * printed on its own or with a few picked people, rather than a whole round.
	 */
	| { kind: 'printed'; reprint: boolean; single: boolean; round: number | null };

/** The fields whose changes are worth recording, in the order they're shown. */
export const TRACKED_FIELDS = [
	'envelopeName',
	'people',
	'address1',
	'address2',
	'city',
	'state',
	'zip',
	'country',
	'email',
	'phone',
	'notes',
	'tags'
] as const;
export type TrackedField = (typeof TRACKED_FIELDS)[number];

type Comparable = Partial<Record<TrackedField, string | string[] | Person[] | null | undefined>>;

/** People are written out one by one, so splitting "Jon & Ann Lee" into two shows as a change. */
const asText = (v: string | string[] | Person[] | null | undefined) =>
	Array.isArray(v)
		? v
				.map((x) =>
					typeof x === 'string'
						? x
						: [x.first, x.last]
								.map((s) => s.trim())
								.filter(Boolean)
								.join(' ')
				)
				.join(', ')
		: (v ?? '').trim();

/**
 * What changed between two versions of a recipient. Only fields present in `after`
 * are compared, so a partial update (an import, an address from a photo) works too.
 */
export const diffRecipient = (before: Comparable, after: Comparable): FieldChanges | null => {
	const changes: FieldChanges = {};
	for (const f of TRACKED_FIELDS) {
		if (!(f in after)) continue;
		const a = asText(before[f]);
		const b = asText(after[f]);
		if (a !== b) changes[f] = [a, b];
	}
	return Object.keys(changes).length ? changes : null;
};

export const sameCard = (a: CardState, b: CardState) =>
	a.status === b.status && (a.round ?? null) === (b.round ?? null);

/** How long a card change can still be folded into the one before it (e.g. a quick undo). */
export const COALESCE_SECONDS = 15 * 60;

/**
 * Whether a new card change just undoes the previous one (same person, same year,
 * same user, within a few minutes), so a mis-tap and its undo can both be dropped
 * instead of filling the history. Real steps such as printed then mailed are kept.
 */
export const undoesCard = (
	prev: { from: CardState; to: CardState; by: string | null; at: Date } | undefined,
	next: { from: CardState; to: CardState; by: string | null; at: Date }
): boolean =>
	!!prev &&
	prev.by === next.by &&
	(next.at.getTime() - prev.at.getTime()) / 1000 <= COALESCE_SECONDS &&
	sameCard(prev.to, next.from) &&
	sameCard(prev.from, next.to);

const ADDRESS_FIELDS = ['address1', 'address2', 'city', 'state', 'zip', 'country'] as const;
export type CurrentAddress = Partial<Record<(typeof ADDRESS_FIELDS)[number], string>>;
/** firstName and lastName were replaced by people, but older events still hold them. */
const NAME_FIELDS = ['envelopeName', 'people', 'firstName', 'lastName'] as const;
const nameLabels: Record<(typeof NAME_FIELDS)[number], string> = {
	envelopeName: 'Envelope',
	people: 'People',
	firstName: 'First',
	lastName: 'Last'
};

const sourceLabels: Record<EventSource, string> = {
	app: '',
	import: 'from a spreadsheet import',
	photo: 'from a photo',
	'hand-out': 'on the hand-out page',
	google: 'from Google Contacts',
	history: ''
};

const addressOf = (changes: FieldChanges, side: 0 | 1, base: CurrentAddress) => {
	const r: Record<string, string> = {};
	for (const f of ADDRESS_FIELDS) r[f] = base[f] ?? '';
	for (const f of ADDRESS_FIELDS) if (changes[f]) r[f] = changes[f][side];
	return formatAddress(r as Parameters<typeof formatAddress>[0]).join(', ');
};

const cardLabel = ({ status, round }: CardState) => {
	if (status === 'to_mail' && round) return `Put in print round ${round}`;
	if (status === 'mailed' && round) return `Mailed (round ${round})`;
	return statusLabels[status];
};

export type DescribedEvent = {
	title: string;
	/** "before → after" lines, or other details. */
	lines: { label: string; before?: string; after: string }[];
	source: string;
};

/**
 * Turns a stored event into words for the timeline. `current` fills in address parts
 * that didn't change, so an old address can be shown in full.
 */
export const describeEvent = (
	detail: EventDetail,
	current: CurrentAddress = {}
): DescribedEvent => {
	const source = 'source' in detail && detail.source ? sourceLabels[detail.source] : '';
	switch (detail.kind) {
		case 'created':
			return {
				title: detail.source === 'history' ? 'In the list' : 'Added',
				lines: [],
				source
			};
		case 'archived':
			return { title: 'Archived', lines: [], source };
		case 'restored':
			return { title: 'Restored to the list', lines: [], source };
		case 'merged':
			return {
				title: 'Merged a duplicate',
				lines: [{ label: 'Duplicate', after: detail.name }],
				source
			};
		case 'printed': {
			const what = detail.reprint ? 'Reprinted envelope' : 'Printed envelope';
			return {
				title: detail.round ? `${what} (round ${detail.round})` : what,
				lines: [],
				source: detail.single ? 'on its own' : ''
			};
		}
		case 'card': {
			const { from, to } = detail;
			let title = cardLabel(to);
			if (to.status === 'returned') title = 'Mail came back';
			else if (to.status === 'pending')
				title = `Marked not sent (was ${cardLabel(from).toLowerCase()})`;
			else if (from.status === to.status && from.round !== to.round) {
				title = to.round ? `Moved to print round ${to.round}` : 'Taken out of the print round';
			}
			return { title, lines: [], source };
		}
		case 'changed': {
			const c = detail.changes;
			const lines: DescribedEvent['lines'] = [];
			const parts: string[] = [];
			if (NAME_FIELDS.some((f) => c[f])) {
				parts.push('name');
				for (const f of NAME_FIELDS) {
					if (!c[f]) continue;
					lines.push({ label: nameLabels[f], before: c[f][0], after: c[f][1] });
				}
			}
			if (ADDRESS_FIELDS.some((f) => c[f])) {
				parts.push('address');
				lines.push({
					label: 'Address',
					before: addressOf(c, 0, current),
					after: addressOf(c, 1, current)
				});
			}
			for (const [f, label] of [
				['email', 'Email'],
				['phone', 'Phone'],
				['tags', 'Tags'],
				['notes', 'Notes']
			] as const) {
				if (!c[f]) continue;
				parts.push(label.toLowerCase());
				lines.push({ label, before: c[f][0], after: c[f][1] });
			}
			const list =
				parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
			return {
				title: list ? `Changed ${list}` : 'Edited',
				lines,
				source
			};
		}
	}
};

/**
 * Whether printing now counts as a reprint: an envelope was already printed for them
 * this season, or their card is already marked mailed (printed before this was logged).
 */
export const isReprint = (printedBefore: boolean, status: CardStatus | undefined) =>
	printedBefore || status === 'mailed' || status === 'returned';

/** Newest year first, newest event first within a year. */
export const groupByYear = <E extends { id: number; year: number; at: Date | number }>(
	events: E[]
) => {
	const time = (e: E) => (e.at instanceof Date ? e.at.getTime() : e.at);
	const years = new Map<number, E[]>();
	// Events in the same second keep the order they were saved in.
	for (const e of [...events].sort((a, b) => time(b) - time(a) || b.id - a.id)) {
		const list = years.get(e.year) ?? [];
		list.push(e);
		years.set(e.year, list);
	}
	return [...years.entries()]
		.sort((a, b) => b[0] - a[0])
		.map(([year, events]) => ({ year, events }));
};
