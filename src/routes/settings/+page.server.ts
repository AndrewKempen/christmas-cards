import { getPrintSettings, savePrintSettings } from '#lib/server/settings.js';
import { parseSettings } from '#lib/settings.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	settings: await getPrintSettings(locals.db)
});

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const settings = parseSettings(Object.fromEntries(await request.formData()));
		await savePrintSettings(locals.db, settings);
		return { saved: true };
	}
};
