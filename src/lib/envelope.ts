import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';
import { envelopeDimensions, type PrintSettings } from './settings.js';

export type EnvelopeAddress = {
	envelopeName: string;
	address1: string;
	address2: string;
	city: string;
	state: string;
	zip: string;
	country: string;
};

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

const PT_PER_IN = 72;
const PT_PER_MM = 72 / 25.4;

/** The built-in PDF fonts only cover Western European characters; swap anything else for a close match. */
const safeText = (font: PDFFont, text: string) => {
	let out = '';
	for (const ch of text) {
		try {
			font.encodeText(ch);
			out += ch;
		} catch {
			const plain = ch.normalize('NFD').replace(/\p{Diacritic}/gu, '');
			try {
				font.encodeText(plain);
				out += plain;
			} catch {
				out += '?';
			}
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
	settings: PrintSettings
): Promise<Uint8Array> => {
	const pdf = await PDFDocument.create();
	pdf.setTitle('Christmas card envelopes');
	const font = await pdf.embedFont(
		settings.font === 'TimesRoman' ? StandardFonts.TimesRoman : StandardFonts.Helvetica
	);

	const { width, height } = envelopeDimensions(settings);
	const W = width * PT_PER_IN;
	const H = height * PT_PER_IN;
	const dx = settings.nudgeX * PT_PER_MM;
	const dy = settings.nudgeY * PT_PER_MM;

	const returnSize = Math.max(7, settings.fontSize - 2);
	const returnLines = settings.returnAddress.split('\n').filter(Boolean);
	const size = settings.fontSize;
	const lineGap = 1.25;

	for (const r of recipients) {
		const page = pdf.addPage([W, H]);

		// Return address: top-left, 3/8" in from the edges.
		let y = H - 0.375 * PT_PER_IN - returnSize + dy;
		for (const line of returnLines) {
			page.drawText(safeText(font, line), { x: 0.375 * PT_PER_IN + dx, y, size: returnSize, font });
			y -= returnSize * lineGap;
		}

		// Recipient: a left-aligned block, centred on the envelope, a touch below the middle.
		const lines = envelopeLines(r).map((l) => safeText(font, l));
		const blockWidth = Math.max(...lines.map((l) => font.widthOfTextAtSize(l, size)));
		const blockHeight = (lines.length - 1) * size * lineGap + size;
		const x = Math.max(W * 0.38, (W - blockWidth) / 2 + 0.25 * PT_PER_IN) + dx;
		const maxX = W - 0.375 * PT_PER_IN - blockWidth;
		y = H * 0.45 + blockHeight / 2 - size + dy;
		for (const line of lines) {
			page.drawText(line, { x: Math.min(x, Math.max(maxX, W * 0.3)), y, size, font });
			y -= size * lineGap;
		}
	}

	return pdf.save();
};
