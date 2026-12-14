import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildEnvelopePdf, canMail, envelopeLines, recipientBlock } from './envelope.js';
import { defaultSettings, parseSettings } from './settings.js';

const smith = {
	envelopeName: 'The Smith Family',
	address1: '1 Main St',
	address2: 'Apt 4',
	city: 'Boston',
	state: 'MA',
	zip: '02134',
	country: 'USA'
};

describe('envelopeLines', () => {
	it('drops the country for US addresses', () => {
		expect(envelopeLines(smith)).toEqual([
			'The Smith Family',
			'1 Main St',
			'Apt 4',
			'Boston, MA  02134'
		]);
	});
	it('keeps other countries, in capitals', () => {
		expect(
			envelopeLines({ ...smith, address2: '', state: 'ON', zip: 'M5V 2T6', country: 'Canada' })
		).toEqual(['The Smith Family', '1 Main St', 'Boston, ON  M5V 2T6', 'CANADA']);
	});
});

describe('canMail', () => {
	it('needs a street, city and (in the US) a zip', () => {
		expect(canMail(smith)).toBe(true);
		expect(canMail({ ...smith, zip: '' })).toBe(false);
		expect(canMail({ ...smith, zip: '', country: 'UK' })).toBe(true);
		expect(canMail({ ...smith, address1: '' })).toBe(false);
	});
});

describe('buildEnvelopePdf', () => {
	const fontFiles = {
		Chancery: readFileSync('static/fonts/envelope-chancery.ttf'),
		Gothic: readFileSync('static/fonts/envelope-gothic.ttf')
	};
	it('makes one A7 landscape page per envelope and copes with any characters', async () => {
		const bytes = await buildEnvelopePdf(
			[smith, { ...smith, envelopeName: 'José Łukasz 王' }],
			{ ...defaultSettings, returnAddress: 'The Smiths\n9 Elm Rd\nAustin, TX 78701' },
			fontFiles
		);
		const doc = await PDFDocument.load(bytes);
		expect(doc.getPageCount()).toBe(2);
		const { width, height } = doc.getPage(0).getSize();
		expect([width, height]).toEqual([7.25 * 72, 5.25 * 72]);
	});
	it('falls back to built-in fonts when the font files are missing', async () => {
		const doc = await PDFDocument.load(await buildEnvelopePdf([smith], defaultSettings));
		expect(doc.getPageCount()).toBe(1);
	});
	it('uses a custom size, landscape whichever way it was typed', async () => {
		const doc = await PDFDocument.load(
			await buildEnvelopePdf(
				[smith],
				parseSettings({ size: 'custom', customWidth: '5', customHeight: '7.5' })
			)
		);
		expect(doc.getPage(0).getSize()).toEqual({ width: 7.5 * 72, height: 5 * 72 });
	});
});

describe('recipientBlock', () => {
	// A fake font whose glyphs reach 0.8 of the size above the baseline and 0.2 below.
	const font = {
		pdf: {
			heightAtSize: (s: number, o?: { descender?: boolean }) =>
				o?.descender === false ? 0.8 * s : s
		},
		has: () => true
	} as unknown as Parameters<typeof recipientBlock>[0][number]['font'];
	it('measures the widest line and the top of the name to the last descender, with a gap after the name', () => {
		const b = recipientBlock(
			[
				{ font, size: 20, width: 150 },
				{ font, size: 10, width: 200 },
				{ font, size: 10, width: 120 }
			],
			1.25
		);
		expect(b).toEqual({ width: 200, ascent: 16, height: 16 + 12.5 + 5 + 12.5 + 2 });
	});
	it('copes with no lines', () => {
		expect(recipientBlock([], 1.25)).toEqual({ width: 0, height: 0, ascent: 0 });
	});
});

describe('parseSettings', () => {
	it('clamps and cleans values', () => {
		const s = parseSettings({
			returnAddress: ' A \n\n B ',
			addressSize: '40',
			nameFont: 'Comic',
			nudgeX: 'x',
			size: 'huge'
		});
		expect(s.returnAddress).toBe('A\nB');
		expect(s.addressSize).toBe(18);
		expect(s.nameFont).toBe('Chancery');
		expect(s.nudgeX).toBe(0);
		expect(s.size).toBe('a7');
	});
	it('gives older saved settings a 12pt Gothic return address', () => {
		const s = parseSettings({ addressFont: 'TimesRoman', addressSize: 14 });
		expect([s.returnFont, s.returnSize]).toEqual(['Gothic', 12]);
		expect(parseSettings({ returnFont: 'Chancery', returnSize: '3' })).toMatchObject({
			returnFont: 'Chancery',
			returnSize: 6
		});
	});
});
