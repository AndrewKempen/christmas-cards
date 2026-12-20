import { browser } from '$app/env';

const KEY = 'list-search';

/**
 * The list page's filters, as a query string ("?status=to_mail&tag=Family"), so links back
 * to the list from other pages land where you left it. Kept in sessionStorage too, so it
 * survives a reload of the edit page.
 */
const saved = $state({ search: browser ? (sessionStorage.getItem(KEY) ?? '') : '' });

export const rememberListSearch = (search: string) => {
	saved.search = search;
	if (!browser) return;
	if (search) sessionStorage.setItem(KEY, search);
	else sessionStorage.removeItem(KEY);
};

/** The list's path plus the filters last used there. */
export const listSearch = () => saved.search;
