/**
 * When the Cloudflare Access sign-in expires, a form save is redirected to the Access
 * login page on another domain. The browser blocks that redirect, so the save fails
 * with a network error and SvelteKit would show a bare "500 Internal Error". These
 * helpers spot that case so the app can say what happened and offer to sign in again.
 */
export const SIGNED_OUT_MESSAGE =
	"Couldn't reach the server. Your sign-in has probably expired (or you're offline). Reload to sign in again, then retry.";

/** True for the error `fetch` throws when the request never got a usable response. */
export const isNetworkError = (e: unknown) =>
	e instanceof TypeError &&
	/Failed to fetch|Load failed|NetworkError|Network request failed|fetch failed/i.test(e.message);
