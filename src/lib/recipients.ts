import { checkRecipient, normaliseZip, type ImportedRecipient } from '#lib/import/spreadsheet.js';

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

export type RecipientValues = ImportedRecipient & { notes: string };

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
	notes: ''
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
	values.zip = normaliseZip(values.zip, values.country);
	const { errors, warnings } = checkRecipient(values);
	return { values, errors, warnings };
};
