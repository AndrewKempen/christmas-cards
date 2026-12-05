/**
 * After a deploy, a page that was already open can ask for code files that no longer
 * exist (their names change with every build). When that happens, reload once to get
 * the new version instead of showing a confusing error.
 */
const KEY = 'reloaded-for-new-version';

export const isStaleChunkError = (e: unknown) =>
	e instanceof Error &&
	/dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
		e.message
	);

/** Returns true if it started a reload (so the caller can skip showing an error). */
export const reloadIfStale = (e: unknown): boolean => {
	if (!isStaleChunkError(e)) return false;
	const last = Number(sessionStorage.getItem(KEY) ?? 0);
	// Only once a minute, so a genuinely missing file can't cause a reload loop.
	if (Date.now() - last < 60_000) return false;
	sessionStorage.setItem(KEY, String(Date.now()));
	location.reload();
	return true;
};

/** `import()` that reloads the page if the file is gone because the app was updated. */
export const importFresh = async <T>(load: () => Promise<T>): Promise<T> => {
	try {
		return await load();
	} catch (e) {
		if (reloadIfStale(e)) return new Promise<T>(() => {});
		throw e;
	}
};
