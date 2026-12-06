import { checkRecipient, normaliseZip, type ImportedRecipient } from '#lib/import/spreadsheet.js';
import { normaliseTags, serialiseTags, splitTags } from '#lib/tags.js';

export const RECIPIENT_FIELDS = [
	'envelopeName',
	'firstName',
	'lastName',
	'address1',
	'address2',
	'city',
	'state',
	'zip',
	'country',
	'email',
	'phone'
] as const satisfies readonly (keyof ImportedRecipient)[];

export type RecipientValues = ImportedRecipient & { notes: string; tags: string[] };

export const emptyRecipient = (): RecipientValues => ({
	envelopeName: '',
	firstName: '',
	lastName: '',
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
	if (!values.envelopeName && (values.firstName || values.lastName)) {
		values.envelopeName = [values.firstName, values.lastName].filter(Boolean).join(' ');
	}
	// A tag typed but not yet added with the button is kept too.
	values.tags = normaliseTags(
		form.getAll('tag').flatMap((v) => (typeof v === 'string' ? splitTags(v) : []))
	);
	values.zip = normaliseZip(values.zip, values.country);
	const { errors, warnings } = checkRecipient(values);
	return { values, errors, warnings };
};

/** The form's values as database columns (tags are stored as JSON). */
export const recipientRow = (values: RecipientValues) => ({
	...values,
	tags: serialiseTags(values.tags)
});
