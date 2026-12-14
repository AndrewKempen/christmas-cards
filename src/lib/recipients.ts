import { checkRecipient, normaliseZip, type ImportedRecipient } from '#lib/import/spreadsheet.js';
import { formatPeople, normalisePeople, serialisePeople } from '#lib/people.js';
import { normaliseTags, serialiseTags, splitTags } from '#lib/tags.js';

export const RECIPIENT_FIELDS = [
	'envelopeName',
	'address1',
	'address2',
	'city',
	'state',
	'zip',
	'country',
	'email',
	'phone'
] as const satisfies readonly Exclude<keyof ImportedRecipient, 'people'>[];

export type RecipientValues = ImportedRecipient & { notes: string; tags: string[] };

export const emptyRecipient = (): RecipientValues => ({
	envelopeName: '',
	people: [],
	address1: '',
	address2: '',
	city: '',
	state: '',
	zip: '',
	country: '',
	email: '',
	phone: '',
	notes: '',
	tags: []
});

/** Reads and tidies the add/edit form. Returns errors keyed by field for the form to show. */
export const readRecipientForm = (form: FormData) => {
	const values = emptyRecipient();
	for (const f of [...RECIPIENT_FIELDS, 'notes'] as const) {
		const raw = form.get(f);
		values[f] = typeof raw === 'string' ? raw.trim().slice(0, f === 'notes' ? 2000 : 300) : '';
	}
	// One row per person: the Nth first name goes with the Nth last name.
	const firsts = form.getAll('personFirst');
	const lasts = form.getAll('personLast');
	values.people = normalisePeople(
		Array.from({ length: Math.max(firsts.length, lasts.length) }, (_, i) => ({
			first: firsts[i],
			last: lasts[i]
		}))
	);
	if (!values.envelopeName) values.envelopeName = formatPeople(values.people);
	// A tag typed but not yet added with the button is kept too.
	values.tags = normaliseTags(
		form.getAll('tag').flatMap((v) => (typeof v === 'string' ? splitTags(v) : []))
	);
	values.zip = normaliseZip(values.zip, values.country);
	const { errors, warnings } = checkRecipient(values);
	return { values, errors, warnings };
};

/** The form's values as database columns (people and tags are stored as JSON). */
export const recipientRow = (values: RecipientValues) => ({
	...values,
	people: serialisePeople(values.people),
	tags: serialiseTags(values.tags)
});
