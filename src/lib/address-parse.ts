import { normaliseZip } from '#lib/import/spreadsheet.js';

/** The address fields a pasted address can fill in. */
export type ParsedAddress = {
	address1: string;
	address2: string;
	city: string;
	state: string;
	zip: string;
	country: string;
};

const US_STATES: Record<string, string> = {
	alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
	connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA',
	hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS',
	kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA',
	michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT',
	nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM',
	'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK',
	oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
	'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA',
	washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'puerto rico': 'PR',
	guam: 'GU', 'virgin islands': 'VI', 'american samoa': 'AS'
}; // prettier-ignore
const US_CODES = new Set([...Object.values(US_STATES), 'AA', 'AE', 'AP', 'MP']);

const CA_PROVINCES: Record<string, string> = {
	alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB', 'new brunswick': 'NB',
	'newfoundland and labrador': 'NL', newfoundland: 'NL', 'nova scotia': 'NS', ontario: 'ON',
	'prince edward island': 'PE', quebec: 'QC', québec: 'QC', saskatchewan: 'SK',
	'northwest territories': 'NT', nunavut: 'NU', yukon: 'YT'
}; // prettier-ignore
const CA_CODES = new Set(Object.values(CA_PROVINCES));

/** Country names (lower case) and how the app writes them. The USA is stored blank. */
const COUNTRIES: Record<string, string> = {
	us: '', usa: '', 'u.s.': '', 'u.s.a.': '', 'u.s.a': '', 'united states': '',
	'united states of america': '', america: '',
	japan: 'Japan', nippon: 'Japan', 日本: 'Japan', 日本国: 'Japan',
	canada: 'Canada',
	uk: 'United Kingdom', 'u.k.': 'United Kingdom', 'united kingdom': 'United Kingdom',
	'great britain': 'United Kingdom', england: 'England', scotland: 'Scotland', wales: 'Wales',
	'northern ireland': 'Northern Ireland', ireland: 'Ireland',
	australia: 'Australia', 'new zealand': 'New Zealand', mexico: 'Mexico', méxico: 'Mexico',
	germany: 'Germany', deutschland: 'Germany', france: 'France', italy: 'Italy', spain: 'Spain',
	netherlands: 'Netherlands', 'the netherlands': 'Netherlands', belgium: 'Belgium',
	switzerland: 'Switzerland', austria: 'Austria', sweden: 'Sweden', norway: 'Norway',
	denmark: 'Denmark', finland: 'Finland', portugal: 'Portugal', poland: 'Poland',
	'south korea': 'South Korea', korea: 'South Korea', 'republic of korea': 'South Korea',
	china: 'China', taiwan: 'Taiwan', 'hong kong': 'Hong Kong', singapore: 'Singapore',
	philippines: 'Philippines', thailand: 'Thailand', vietnam: 'Vietnam', india: 'India',
	brazil: 'Brazil', argentina: 'Argentina', chile: 'Chile', 'south africa': 'South Africa',
	israel: 'Israel', kenya: 'Kenya'
}; // prettier-ignore

const JP_PREFECTURES = [
	'Hokkaido', 'Aomori', 'Iwate', 'Miyagi', 'Akita', 'Yamagata', 'Fukushima', 'Ibaraki', 'Tochigi',
	'Gunma', 'Saitama', 'Chiba', 'Tokyo', 'Kanagawa', 'Niigata', 'Toyama', 'Ishikawa', 'Fukui',
	'Yamanashi', 'Nagano', 'Gifu', 'Shizuoka', 'Aichi', 'Mie', 'Shiga', 'Kyoto', 'Osaka', 'Hyogo',
	'Nara', 'Wakayama', 'Tottori', 'Shimane', 'Okayama', 'Hiroshima', 'Yamaguchi', 'Tokushima',
	'Kagawa', 'Ehime', 'Kochi', 'Fukuoka', 'Saga', 'Nagasaki', 'Kumamoto', 'Oita', 'Miyazaki',
	'Kagoshima', 'Okinawa'
]; // prettier-ignore
// "Tokyo", "Tokyo-to", "Osaka-fu", "Kanagawa-ken", "Hokkaidō", optionally followed by the postcode.
const JP_PREF_RE = new RegExp(`^(${JP_PREFECTURES.join('|')})(?:[-\\s]?(?:to|fu|ken|do))?$`, 'i');
const JP_ZIP = /〒?\s*(\d{3})[-‐－ー]?(\d{4})/;
const US_ZIP = /^(\d{5})(?:[-\s]?(\d{4}))?$/;
const CA_ZIP = /^([A-Z]\d[A-Z])\s?(\d[A-Z]\d)$/i;
const UK_ZIP = /^([A-Z]{1,2}\d[A-Z\d]?)\s?(\d[A-Z]{2})$/i;
const CJK = /[぀-ヿ㐀-鿿]/;
const UNIT =
	/^(.*\S)\s*,?\s+((?:apt|apartment|unit|suite|ste|bldg|building|fl|floor|rm|room|lot|space|trlr|dept)\.?\s*#?\s*[\w-]+|#\s*[\w-]+)$/i;

const STREET_TYPES =
	'st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|cir|circle|way|pl|place|ter|terrace|trl|trail|pkwy|parkway|hwy|highway|loop|sq|square|pike|run|row|path|walk|xing|crossing';
// "123 Main St Apt 4 Springfield": street (with any unit), then the city.
const STREET_THEN_CITY = new RegExp(
	`^(\\d.*?\\b(?:${STREET_TYPES})\\.?(?:\\s+[NSEW]{1,2})?(?:\\s+(?:apt|unit|suite|ste|#)\\.?\\s*#?\\s*[\\w-]+)?)\\s+([A-Za-z].*)$`,
	'i'
);

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const asCountry = (s: string): string | undefined => {
	const key = clean(s).toLowerCase().replace(/\.$/, '');
	if (key in COUNTRIES) return COUNTRIES[key];
	if (`${key}.` in COUNTRIES) return COUNTRIES[`${key}.`];
	return undefined;
};

/** Splits a pasted address into its parts: lines first, then commas. */
const pieces = (text: string) =>
	text
		.split(/\r?\n|,|，|、/)
		.map(clean)
		.filter(Boolean);

/** Moves "Apt 4" off the end of a street line into the second line. */
const splitUnit = (street: string[]): [string, string] => {
	const [first = '', ...rest] = street;
	if (rest.length) return [first, rest.join(', ')];
	const m = first.match(UNIT);
	// Keep a street that is only a unit ("Apt 4") or a PO box intact.
	if (m && /\d/.test(m[1]) && !/^p\.?\s*o\.?\s*box/i.test(first)) return [m[1], m[2]];
	return [first, ''];
};

const titleIfShouting = (s: string) =>
	s === s.toUpperCase() && /[A-Z]{3}/.test(s)
		? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())
		: s;

/**
 * Reads the region and postcode off the end of the city line, for the USA and Canada.
 * Accepts "Springfield, IL 62701", "Springfield IL 62701", "Springfield, Illinois, 62701"
 * and "Toronto ON M5V 2T6". Returns the pieces left over for the street and city.
 */
const northAmerican = (parts: string[]) => {
	// Glue the tail back together so commas between city, state and zip don't matter.
	for (let take = 1; take <= Math.min(3, parts.length); take++) {
		const tail = parts.slice(-take).join(' ');
		const m = tail.match(
			/^(.*?)\s*\b([A-Za-z][A-Za-z.\s]*?)\.?\s+(\d{5}(?:[-\s]?\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d)$/i
		);
		if (!m) continue;
		const region = m[2];
		let [, city, , zip] = m;
		// The region may have swallowed part of the city ("Salt Lake City UT").
		const words = `${city} ${region}`.trim().split(/\s+/);
		let code = '';
		let country = '';
		for (let n = Math.min(4, words.length); n >= 1; n--) {
			const r = words.slice(-n).join(' ').replace(/\./g, '');
			const lower = r.toLowerCase();
			if (n === 1 && US_CODES.has(r.toUpperCase()) && US_ZIP.test(zip)) code = r.toUpperCase();
			else if (US_STATES[lower] && US_ZIP.test(zip)) code = US_STATES[lower];
			else if (n === 1 && CA_CODES.has(r.toUpperCase()) && CA_ZIP.test(zip)) {
				code = r.toUpperCase();
				country = 'Canada';
			} else if (CA_PROVINCES[lower] && CA_ZIP.test(zip)) {
				code = CA_PROVINCES[lower];
				country = 'Canada';
			}
			if (code) {
				city = words.slice(0, -n).join(' ');
				break;
			}
		}
		if (!code) continue;
		const rest = parts.slice(0, -take);
		if (!city) city = rest.pop() ?? '';
		// All on one line with no commas: the city starts after the street type.
		if (!rest.length) {
			const m = city.match(STREET_THEN_CITY);
			if (m) {
				rest.push(m[1]);
				city = m[2];
			}
		}
		if (country === 'Canada') zip = zip.toUpperCase().replace(CA_ZIP, '$1 $2');
		return { rest, city: clean(city), state: code, zip, country };
	}
	return null;
};

/** Romanised Japanese: "1-2-3 Jingumae, Shibuya-ku, Tokyo 150-0001". */
const japanRomaji = (parts: string[]) => {
	const rest = [...parts];
	let zip = '';
	let state = '';
	// The postcode may be on its own, before or after the prefecture.
	for (let i = rest.length - 1; i >= 0 && i >= rest.length - 3; i--) {
		const m = rest[i].match(JP_ZIP);
		if (!m) continue;
		zip = `${m[1]}-${m[2]}`;
		rest[i] = clean(rest[i].replace(m[0], ''));
		if (!rest[i]) rest.splice(i, 1);
		break;
	}
	for (let i = rest.length - 1; i >= 0 && i >= rest.length - 2; i--) {
		// The prefecture may share a piece with the city ("Shibuya-ku Tokyo").
		const words = rest[i].split(' ');
		const last = words.at(-1) ?? '';
		if (JP_PREF_RE.test(rest[i])) {
			state = rest[i];
			rest.splice(i, 1);
		} else if (JP_PREF_RE.test(last) && words.length > 1) {
			state = last;
			rest[i] = words.slice(0, -1).join(' ');
		} else continue;
		break;
	}
	if (!zip && !state) return null;
	const city = rest.length > 1 ? (rest.pop() ?? '') : '';
	return { rest, city, state, zip };
};

/** Japanese script: "〒150-0001 東京都渋谷区神宮前1-2-3 ABCビル101". */
const japanKanji = (text: string): ParsedAddress | null => {
	let t = clean(text.replace(/\r?\n/g, ' ').replace(/日本国?/, ''));
	let zip = '';
	const z = t.match(JP_ZIP);
	if (z) {
		zip = `${z[1]}-${z[2]}`;
		t = clean(t.replace(z[0], ''));
	}
	const pref = t.match(/^(東京都|北海道|京都府|大阪府|\S{2,3}?県)/);
	const state = pref?.[1] ?? '';
	if (pref) t = t.slice(state.length);
	// City is the first 市/区/町/村/郡 unit (a 郡 is followed by its 町 or 村).
	const city = t.match(/^(\S+?郡\S+?[町村]|\S+?市(?:\S+?区)?|\S+?[区町村])/)?.[1] ?? '';
	t = clean(t.slice(city.length));
	if (!state || !t) return null;
	const [address1, address2 = ''] = t.split(/\s+(.*)/);
	return { address1, address2, city, state, zip, country: 'Japan' };
};

/** Other countries: the postcode sits beside the city ("75001 Paris", "London SW1A 1AA"). */
const elsewhere = (parts: string[]) => {
	const rest = [...parts];
	let line = rest.pop() ?? '';
	let zip = '';
	let state = '';
	// A postcode on a line of its own (UK style).
	if (rest.length > 1 && (UK_ZIP.test(line) || /^\d{4,6}$/.test(line))) {
		zip = line.toUpperCase();
		line = rest.pop() ?? '';
	}
	let m;
	if (!zip && (m = line.match(/^(\d{4,6}(?:-\d{3})?)\s+(.+)$/))) [, zip, line] = m;
	else if (!zip && (m = line.match(/^(.+?)\s+([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})$/i))) {
		line = m[1];
		zip = m[2].toUpperCase();
	} else if (!zip && (m = line.match(/^(.+?)\s+(\d{4,6})$/))) {
		[, line, zip] = m;
		// Australia: "Sydney NSW 2000".
		const s = line.match(/^(.+?)\s+([A-Z]{2,3})$/);
		if (s) [, line, state] = s;
	}
	return { rest, city: line, state, zip };
};

/**
 * Splits a full address typed or pasted into the street field into its separate fields.
 * Works offline. Returns null when the text looks like just a street, so the field is
 * left alone.
 */
export const parseAddress = (text: string): ParsedAddress | null => {
	if (!text?.trim()) return null;
	if (CJK.test(text) && !/[a-z]{3}/i.test(text.replace(/japan/i, ''))) return japanKanji(text);

	let parts = pieces(text);
	if (parts.length < 2 && !/\d{5}|[A-Z]\d[A-Z]\s?\d[A-Z]\d|\d{3}-\d{4}/i.test(text)) return null;

	// A trailing country, on its own piece or at the end of the last one ("Tokyo Japan").
	let country: string | undefined = asCountry(parts.at(-1) ?? '');
	if (country !== undefined) parts = parts.slice(0, -1);
	else {
		const m = (parts.at(-1) ?? '').match(/^(.*\S)\s+(\S+(?:\s\S+){0,3})$/);
		for (const words of m ? [m[2], ...m[2].split(' ').slice(1)] : []) {
			const c = asCountry(words);
			if (c === undefined) continue;
			country = c;
			parts[parts.length - 1] = clean(m![0].slice(0, -words.length));
			break;
		}
	}
	if (!parts.length) return null;

	if (country === undefined || country === '' || country === 'Canada') {
		const na = northAmerican(parts);
		if (na && na.rest.length) {
			const [address1, address2] = splitUnit(na.rest);
			return {
				address1,
				address2,
				city: na.city,
				state: na.state,
				zip: normaliseZip(na.country ? na.zip : na.zip.replace(/\s/, '-'), na.country),
				country: na.country
			};
		}
	}

	if (country === 'Japan' || (country === undefined && parts.some((p) => JP_ZIP.test(p)))) {
		const jp = japanRomaji(parts);
		if (jp && jp.rest.length && (country === 'Japan' || (jp.zip && jp.state))) {
			const [address1, address2] = splitUnit(jp.rest);
			return { address1, address2, city: jp.city, state: jp.state, zip: jp.zip, country: 'Japan' };
		}
	}

	// Without a country or a US/Canadian city line, it's most likely just a street.
	if (!country || parts.length < 2) return null;
	const other = elsewhere(parts);
	if (!other.rest.length) return null;
	const [address1, address2] = splitUnit(other.rest);
	return {
		address1,
		address2,
		city: titleIfShouting(other.city),
		state: other.state,
		zip: other.zip,
		country
	};
};
