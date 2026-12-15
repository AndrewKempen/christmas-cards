/** Envelope printing settings, stored as JSON in the `setting` table. */

export const envelopeSizes = {
	a7: { label: 'A7 (7¼ × 5¼ in), fits 5×7 cards', width: 7.25, height: 5.25 },
	'5x7': { label: '7 × 5 in', width: 7, height: 5 },
	custom: { label: 'Custom', width: 7.25, height: 5.25 }
} as const;
export type EnvelopeSize = keyof typeof envelopeSizes;

export const fonts = {
	Chancery: {
		label: 'Chancery script (like Monotype Corsiva)',
		css: "'Envelope Chancery', cursive",
		file: '/fonts/envelope-chancery.ttf'
	},
	Gothic: {
		label: 'Gothic (like Century Gothic)',
		css: "'Envelope Gothic', sans-serif",
		file: '/fonts/envelope-gothic.ttf'
	},
	Helvetica: { label: 'Helvetica', css: 'Helvetica, Arial, sans-serif', file: null },
	TimesRoman: { label: 'Times', css: "'Times New Roman', Times, serif", file: null }
} as const;
export type EnvelopeFont = keyof typeof fonts;

export type PrintSettings = {
	/** One line per row, e.g. "The Smiths\n1 Main St\nBoston, MA 02134". */
	returnAddress: string;
	size: EnvelopeSize;
	/** Inches, used when size is "custom". */
	customWidth: number;
	customHeight: number;
	/** Font and point size for the recipient's name line. */
	nameFont: EnvelopeFont;
	nameSize: number;
	/** Font and point size for the rest of the address. */
	addressFont: EnvelopeFont;
	addressSize: number;
	/** Font and point size for the return address. */
	returnFont: EnvelopeFont;
	returnSize: number;
	/**
	 * Print with the flap folded open, so the envelope feeds flat. The page is then
	 * taller by `flapHeight` (inches), added above the envelope's top edge; the
	 * address and return address stay where they are on the envelope itself.
	 */
	flapOpen: boolean;
	flapHeight: number;
	/** Shifts everything right/up in millimetres, to line up with how the printer feeds. */
	nudgeX: number;
	nudgeY: number;
};

export const defaultSettings: PrintSettings = {
	returnAddress: '',
	size: 'a7',
	customWidth: 7.25,
	customHeight: 5.25,
	nameFont: 'Chancery',
	nameSize: 20,
	addressFont: 'Gothic',
	addressSize: 12,
	returnFont: 'Gothic',
	returnSize: 12,
	// Andrew's A7 envelopes measure 7 29/32" tall with the flap open.
	flapOpen: false,
	flapHeight: 7 + 29 / 32 - 5.25,
	nudgeX: 0,
	nudgeY: 0
};

const num = (v: unknown, min: number, max: number, fallback: number) => {
	const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
	return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Reads inches typed as a decimal or a fraction: "2.65625", "2 21/32", "21/32". */
export const parseInches = (v: unknown): unknown => {
	if (typeof v !== 'string') return v;
	const m = v
		.trim()
		.replace(/["”″]|in(ches)?$/i, '')
		.trim()
		.match(/^(?:(\d+(?:\.\d+)?)\s+)?(\d+)\s*\/\s*(\d+)$/);
	if (!m) return v;
	const [, whole, n, d] = m;
	return Number(d) ? Number(whole ?? 0) + Number(n) / Number(d) : v;
};

const font = (v: unknown, fallback: EnvelopeFont): EnvelopeFont =>
	typeof v === 'string' && v in fonts ? (v as EnvelopeFont) : fallback;

/** Accepts anything (stored JSON or form values) and returns valid settings. */
export const parseSettings = (raw: unknown): PrintSettings => {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const d = defaultSettings;
	return {
		returnAddress:
			typeof r.returnAddress === 'string'
				? r.returnAddress
						.split(/\r?\n/)
						.map((l) => l.trim())
						.filter(Boolean)
						.slice(0, 6)
						.join('\n')
						.slice(0, 400)
				: d.returnAddress,
		size: typeof r.size === 'string' && r.size in envelopeSizes ? (r.size as EnvelopeSize) : d.size,
		customWidth: num(r.customWidth, 3, 12, d.customWidth),
		customHeight: num(r.customHeight, 3, 9, d.customHeight),
		nameFont: font(r.nameFont, d.nameFont),
		nameSize: num(r.nameSize, 8, 32, d.nameSize),
		addressFont: font(r.addressFont, d.addressFont),
		addressSize: num(r.addressSize, 8, 18, d.addressSize),
		returnFont: font(r.returnFont, d.returnFont),
		returnSize: num(r.returnSize, 6, 18, d.returnSize),
		// Stored as a boolean; a form checkbox sends "on" when ticked and nothing when not.
		flapOpen: r.flapOpen === true || r.flapOpen === 'on' || r.flapOpen === 'true',
		flapHeight: num(parseInches(r.flapHeight), 0.25, 6, d.flapHeight),
		nudgeX: num(r.nudgeX, -20, 20, d.nudgeX),
		nudgeY: num(r.nudgeY, -20, 20, d.nudgeY)
	};
};

/** Envelope width and height in inches (landscape). */
export const envelopeDimensions = (s: PrintSettings) =>
	s.size === 'custom'
		? {
				width: Math.max(s.customWidth, s.customHeight),
				height: Math.min(s.customWidth, s.customHeight)
			}
		: { width: envelopeSizes[s.size].width, height: envelopeSizes[s.size].height };

/**
 * The printed page in inches: the envelope, plus the open flap above it in
 * flap-open mode. `flap` is 0 when the flap is closed.
 */
export const pageDimensions = (s: PrintSettings) => {
	const env = envelopeDimensions(s);
	const flap = s.flapOpen ? s.flapHeight : 0;
	return { width: env.width, height: env.height + flap, envelopeHeight: env.height, flap };
};

/** Inches as a mixed fraction to the nearest 1/32, e.g. 7.90625 → 7 29/32. */
export const formatInches = (inches: number) => {
	let whole = Math.floor(inches);
	let n = Math.round((inches - whole) * 32);
	if (n === 32) {
		whole += 1;
		n = 0;
	}
	if (n === 0) return String(whole);
	let d = 32;
	while (n % 2 === 0) {
		n /= 2;
		d /= 2;
	}
	return whole ? `${whole} ${n}/${d}` : `${n}/${d}`;
};
