import { normaliseZip } from '#lib/import/spreadsheet.js';

/** The recipient fields a photo of an address can fill in. */
export const ADDRESS_FIELDS = [
	'envelopeName',
	'address1',
	'address2',
	'city',
	'state',
	'zip',
	'country'
] as const;

export type AddressField = (typeof ADDRESS_FIELDS)[number];
export type AddressValues = Record<AddressField, string>;

export const addressLabels: Record<AddressField, string> = {
	envelopeName: 'Name on envelope',
	address1: 'Street address',
	address2: 'Apartment, unit, etc.',
	city: 'City',
	state: 'State',
	zip: 'Zip code',
	country: 'Country'
};

/** One address the photo showed, as the server returns it to the page. */
export type FoundAddress = AddressValues & {
	/** Where on the envelope it was, e.g. "Return address". */
	label: string;
	/** Fields the model could not read with confidence (smudged, handwriting). */
	unsure: AddressField[];
};

export type DiffRow = {
	field: AddressField;
	label: string;
	current: string;
	proposed: string;
	changed: boolean;
	/** Whether the change should be ticked when the review opens. */
	suggested: boolean;
	unsure: boolean;
};

const US = /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i;

/** Tidies what the model read so it matches how the app stores addresses. */
export const tidyAddress = (raw: Partial<Record<AddressField, unknown>>): AddressValues => {
	const out = {} as AddressValues;
	for (const f of ADDRESS_FIELDS) {
		const v = raw[f];
		out[f] = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
	}
	// The app leaves country blank for the USA.
	if (US.test(out.country)) out.country = '';
	if (!out.country) out.state = out.state.replace(/\.$/, '').toUpperCase();
	out.zip = normaliseZip(out.zip, out.country);
	return out;
};

const same = (a: string, b: string) =>
	a
		.replace(/[\s.,]+/g, ' ')
		.trim()
		.toLowerCase() ===
	b
		.replace(/[\s.,]+/g, ' ')
		.trim()
		.toLowerCase();

/**
 * Compares the current address with one read from a photo.
 * Address changes are ticked by default. A blank in the photo never clears a field,
 * except the second street line when the street itself changed (a move to a house
 * from an apartment). The name is only ticked when the recipient has none yet, since
 * a name on an envelope is often written differently from how we print it.
 */
export const diffAddress = (current: AddressValues, found: FoundAddress): DiffRow[] => {
	const streetChanged = !!found.address1 && !same(current.address1, found.address1);
	return ADDRESS_FIELDS.map((field) => {
		const cur = current[field] ?? '';
		let proposed = found[field] ?? '';
		if (!proposed && !(field === 'address2' && streetChanged)) proposed = cur;
		const changed = !same(cur, proposed);
		const suggested = changed && (field === 'envelopeName' ? !cur : true);
		return {
			field,
			label: addressLabels[field],
			current: cur,
			proposed,
			changed,
			suggested,
			unsure: found.unsure.includes(field)
		};
	});
};

/** Reads only the address fields from a form, for saving an applied photo address. */
export const readAddressForm = (form: FormData, currentCountry = '') => {
	const values: Partial<AddressValues> = {};
	for (const f of ADDRESS_FIELDS) {
		const raw = form.get(f);
		if (typeof raw === 'string') values[f] = raw.trim().slice(0, 300);
	}
	if (values.zip !== undefined)
		values.zip = normaliseZip(values.zip, values.country ?? currentCountry);
	if (values.envelopeName === '') delete values.envelopeName;
	return values;
};
