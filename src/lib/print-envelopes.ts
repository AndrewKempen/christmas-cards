import { deserialize } from '$app/forms';
import type { EnvelopeAddress } from './envelope.js';
import type { PrintSettings } from './settings.js';
import { importFresh } from './stale-app.js';

let lastUrl = '';

/**
 * Builds the envelope PDF in the browser and opens it in a new tab for printing.
 * Returns its blob: URL, as a fallback link if the pop-up was blocked.
 */
export const openEnvelopePdf = async (
	people: EnvelopeAddress[],
	settings: PrintSettings
): Promise<string> => {
	const { buildEnvelopePdf, loadFontFiles } = await importFresh(() => import('./envelope.js'));
	const bytes = await buildEnvelopePdf(people, settings, await loadFontFiles(settings));
	if (lastUrl) URL.revokeObjectURL(lastUrl);
	lastUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
	window.open(lastUrl, '_blank');
	return lastUrl;
};

/**
 * Notes in each person's history that their envelope was printed. Never changes their
 * card. Best effort: a failure here shouldn't stop the printing.
 */
export const logPrinted = async (ids: string[], { single }: { single: boolean }) => {
	const body = new FormData();
	for (const id of ids) body.append('id', id);
	if (single) body.set('single', '1');
	try {
		const res = await fetch('?/logPrinted', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		return deserialize(await res.text()).type === 'success';
	} catch {
		return false;
	}
};
