import { seasonFor } from '#lib/season.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
	userEmail: locals.userEmail,
	season: seasonFor()
});
