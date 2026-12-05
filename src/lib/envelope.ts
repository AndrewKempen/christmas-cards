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
	const needed = [...new Set([settings.nameFont, settings.addressFont])];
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

type Font = { pdf: PDFFont; has: (ch: string) => boolean };

const embed = async (doc: PDFDocument, name: EnvelopeFont, files: FontFiles): Promise<Font> => {
	const data = files[name];
	if (fonts[name].file && data) {
		// Embed whole fonts: pdf-lib's subsetting drops glyphs from these fonts.
		const pdf = await doc.embedFont(data, { subset: false });
		const chars = new Set(pdf.getCharacterSet());
		return { pdf, has: (ch) => chars.has(ch.codePointAt(0)!) };
	}
	const pdf = await doc.embedFont(
		name === 'TimesRoman' ? StandardFonts.TimesRoman : StandardFonts.Helvetica
	);
	return {
		pdf,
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
	const nameFont = await embed(doc, settings.nameFont, fontFiles);
	const addressFont =
		settings.addressFont === settings.nameFont
			? nameFont
			: await embed(doc, settings.addressFont, fontFiles);

	const { width, height } = envelopeDimensions(settings);
	const W = width * PT_PER_IN;
	const H = height * PT_PER_IN;
	const dx = settings.nudgeX * PT_PER_MM;
	const dy = settings.nudgeY * PT_PER_MM;
	const lineGap = 1.25;

	const returnSize = Math.max(7, settings.addressSize - 2);
	const returnLines = settings.returnAddress.split('\n').filter(Boolean);

	for (const r of recipients) {
		const page = doc.addPage([W, H]);

		// Return address: top-left, 3/8" in from the edges.
		let y = H - 0.375 * PT_PER_IN - returnSize + dy;
		for (const line of returnLines) {
			page.drawText(safeText(addressFont, line), {
				x: 0.375 * PT_PER_IN + dx,
				y,
				size: returnSize,
				font: addressFont.pdf
			});
			y -= returnSize * lineGap;
		}

		// Recipient: name in the name font, then the address. Left-aligned block,
		// centred on the envelope and a touch below the middle.
		const lines = envelopeLines(r).map((text, i) => {
			const font = i === 0 ? nameFont : addressFont;
			const size = i === 0 ? settings.nameSize : settings.addressSize;
			const safe = safeText(font, text);
			return { text: safe, font, size, width: font.pdf.widthOfTextAtSize(safe, size) };
		});
		const blockWidth = Math.max(...lines.map((l) => l.width));
		const blockHeight = lines.reduce((h, l, i) => h + (i ? l.size * lineGap : l.size), 0);
		const x = Math.min(
			Math.max(W * 0.36, (W - blockWidth) / 2 + 0.25 * PT_PER_IN),
			Math.max(W - 0.375 * PT_PER_IN - blockWidth, W * 0.25)
		);
		y = H * 0.45 + blockHeight / 2 + dy;
		lines.forEach((l, i) => {
			y -= i === 0 ? l.size : l.size * lineGap;
			page.drawText(l.text, { x: x + dx, y, size: l.size, font: l.font.pdf });
		});
	}

	return doc.save();
};
