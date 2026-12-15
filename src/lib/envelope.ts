import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';
import { envelopeDimensions, fonts, type EnvelopeFont, type PrintSettings } from './settings.js';

export type EnvelopeAddress = {
	envelopeName: string;
	address1: string;
	address2: string;
	city: string;
	state: string;
	zip: string;
	country: string;
};

/** Font files (bytes) for the fonts that aren't built into PDF readers. */
export type FontFiles = Partial<Record<EnvelopeFont, ArrayBuffer | Uint8Array>>;

const isUS = (country: string) =>
	!country || /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i.test(country.trim());

/** The lines printed on the envelope, in USPS order. The country is left off for US addresses. */
export const envelopeLines = (r: EnvelopeAddress): string[] => {
	const cityLine = [r.city, [r.state, r.zip].filter(Boolean).join('  ')].filter(Boolean).join(', ');
	return [
		r.envelopeName,
		r.address1,
		r.address2,
		cityLine,
		isUS(r.country) ? '' : r.country.toUpperCase()
	].filter(Boolean);
};

export const canMail = (r: EnvelopeAddress) =>
	Boolean(r.address1 && r.city && (r.zip || !isUS(r.country)));

/** Downloads the font files the settings need (browser only). */
export const loadFontFiles = async (settings: PrintSettings): Promise<FontFiles> => {
	const needed = [...new Set([settings.nameFont, settings.addressFont, settings.returnFont])];
	const files: FontFiles = {};
	await Promise.all(
		needed.map(async (f) => {
			const url = fonts[f].file;
			if (url) files[f] = await (await fetch(url)).arrayBuffer();
		})
	);
	return files;
};

const PT_PER_IN = 72;
const PT_PER_MM = 72 / 25.4;

/** Inches from the envelope's left and top edges to the return address text. */
export const RETURN_MARGIN = 0.375;

/** `capHeight` is the height of capital letters as a fraction of the font size. */
type Font = { pdf: PDFFont; has: (ch: string) => boolean; capHeight: number };

/** Cap heights of the built-in PDF fonts, from their AFM files. */
const standardCapHeight = { Helvetica: 0.718, TimesRoman: 0.662 };

const embed = async (doc: PDFDocument, name: EnvelopeFont, files: FontFiles): Promise<Font> => {
	const data = files[name];
	if (fonts[name].file && data) {
		// Embed whole fonts: pdf-lib's subsetting drops glyphs from these fonts.
		const pdf = await doc.embedFont(data, { subset: false });
		const chars = new Set(pdf.getCharacterSet());
		const face = fontkit.create(data instanceof Uint8Array ? data : new Uint8Array(data));
		return {
			pdf,
			has: (ch) => chars.has(ch.codePointAt(0)!),
			capHeight: face.capHeight / face.unitsPerEm || 0.7
		};
	}
	const standard = name === 'TimesRoman' ? 'TimesRoman' : 'Helvetica';
	const pdf = await doc.embedFont(StandardFonts[standard]);
	return {
		pdf,
		capHeight: standardCapHeight[standard],
		has: (ch) => {
			try {
				pdf.encodeText(ch);
				return true;
			} catch {
				return false;
			}
		}
	};
};

/** Swap characters a font can't draw for a close match (é → e) or "?". */
const safeText = (font: Font, text: string) => {
	let out = '';
	for (const ch of text) {
		if (ch === ' ' || font.has(ch)) out += ch;
		else {
			const plain = ch.normalize('NFD').replace(/\p{Diacritic}/gu, '');
			out += plain && [...plain].every((c) => font.has(c)) ? plain : '?';
		}
	}
	return out;
};

type Line = { font: Font; size: number; width: number };

/** Extra space between the name and the address, as a fraction of the address size. */
export const NAME_GAP = 0.5;

/** Baseline-to-baseline distance from the line before line `i` (i ≥ 1) down to it. */
const lineStep = (l: { size: number }, i: number, lineGap: number) =>
	l.size * lineGap + (i === 1 ? l.size * NAME_GAP : 0);

/**
 * Size of the recipient block: its widest line, and its height from the top of the
 * first line's glyphs to the bottom of the last line's descenders. `ascent` is how far
 * the first baseline sits below the top.
 */
export const recipientBlock = (lines: Line[], lineGap: number) => {
	if (!lines.length) return { width: 0, height: 0, ascent: 0 };
	const first = lines[0];
	const last = lines[lines.length - 1];
	const ascent = first.font.pdf.heightAtSize(first.size, { descender: false });
	const descent =
		last.font.pdf.heightAtSize(last.size) -
		last.font.pdf.heightAtSize(last.size, { descender: false });
	const baselines = lines.reduce((h, l, i) => (i ? h + lineStep(l, i, lineGap) : h), 0);
	return {
		width: Math.max(...lines.map((l) => l.width)),
		height: ascent + baselines + descent,
		ascent
	};
};

/**
 * Builds one landscape page per envelope at the envelope's exact size, so it prints
 * correctly at "Actual size" with no scaling.
 */
export const buildEnvelopePdf = async (
	recipients: EnvelopeAddress[],
	settings: PrintSettings,
	fontFiles: FontFiles = {}
): Promise<Uint8Array> => {
	const doc = await PDFDocument.create();
	doc.setTitle('Christmas card envelopes');
	doc.registerFontkit(fontkit);
	const embedded = new Map<EnvelopeFont, Promise<Font>>();
	const load = (name: EnvelopeFont) => {
		if (!embedded.has(name)) embedded.set(name, embed(doc, name, fontFiles));
		return embedded.get(name)!;
	};
	const nameFont = await load(settings.nameFont);
	const addressFont = await load(settings.addressFont);
	const returnFont = await load(settings.returnFont);

	const { width, height } = envelopeDimensions(settings);
	const W = width * PT_PER_IN;
	const H = height * PT_PER_IN;
	const flap = settings.flapOpen ? settings.flapHeight * PT_PER_IN : 0;
	const dx = settings.nudgeX * PT_PER_MM;
	const dy = settings.nudgeY * PT_PER_MM;
	const lineGap = 1.25;

	const returnSize = settings.returnSize;
	const returnLines = settings.returnAddress.split('\n').filter(Boolean);

	for (const r of recipients) {
		// With the flap open the page is taller; the flap sits above the envelope's top
		// edge, so everything below is drawn exactly as on a closed envelope.
		const page = doc.addPage([W, H + flap]);

		// Return address: top-left, with the same 3/8" margin to the left edge and
		// to the top of the capital letters on the first line.
		let y = H - RETURN_MARGIN * PT_PER_IN - returnFont.capHeight * returnSize + dy;
		for (const line of returnLines) {
			page.drawText(safeText(returnFont, line), {
				x: RETURN_MARGIN * PT_PER_IN + dx,
				y,
				size: returnSize,
				font: returnFont.pdf
			});
			y -= returnSize * lineGap;
		}

		// Recipient: name in the name font, then the address. The lines stay
		// left-aligned with each other, and the block's bounding box (widest line,
		// top of the name to the bottom of the last line) sits at the envelope's centre.
		const lines = envelopeLines(r).map((text, i) => {
			const font = i === 0 ? nameFont : addressFont;
			const size = i === 0 ? settings.nameSize : settings.addressSize;
			const safe = safeText(font, text);
			return { text: safe, font, size, width: font.pdf.widthOfTextAtSize(safe, size) };
		});
		const block = recipientBlock(lines, lineGap);
		const margin = 0.375 * PT_PER_IN;
		const x = Math.max(margin, (W - block.width) / 2);
		const top = (H + block.height) / 2;
		let baseline = top - block.ascent;
		lines.forEach((l, i) => {
			if (i) baseline -= lineStep(l, i, lineGap);
			page.drawText(l.text, { x: x + dx, y: baseline + dy, size: l.size, font: l.font.pdf });
		});
	}

	return doc.save();
};
