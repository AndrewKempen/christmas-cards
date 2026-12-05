import { createLocalJWKSet, decodeProtectedHeader, jwtVerify, type JSONWebKeySet } from 'jose';

/**
 * Verifies the Cloudflare Access token on a request and returns the signed-in email.
 * Cloudflare Access sits in front of the Worker and only lets in the emails in its
 * policy; checking the token here makes sure nobody can reach the Worker around it
 * (for example through the workers.dev URL if Access isn't applied there).
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 *
 * The signing keys are cached as plain data and fetched inside the current request.
 * (A shared remote key set can hand one request a fetch started by another, which
 * Workers doesn't allow, and that made sign-in fail at random.)
 */
const keysByIssuer = new Map<string, JSONWebKeySet>();

const fetchKeys = async (issuer: string) => {
	const res = await fetch(`${issuer}/cdn-cgi/access/certs`);
	if (!res.ok) throw new Error(`Access certs returned ${res.status}`);
	const keys = (await res.json()) as JSONWebKeySet;
	keysByIssuer.set(issuer, keys);
	return keys;
};

const keysFor = async (issuer: string, kid: string | undefined) => {
	const cached = keysByIssuer.get(issuer);
	if (cached && (!kid || cached.keys.some((k) => k.kid === kid))) return cached;
	return fetchKeys(issuer);
};

export const verifyAccessRequest = async (
	request: Request,
	teamDomain: string,
	audience: string
): Promise<string | null> => {
	const header = request.headers.get('cf-access-jwt-assertion');
	const cookie = request.headers.get('cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
	const tokens = [...new Set([header, cookie].filter((t): t is string => !!t))];
	if (tokens.length === 0) {
		console.warn('Access: no token', {
			method: request.method,
			path: new URL(request.url).pathname
		});
		return null;
	}

	const issuer = `https://${teamDomain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
	const failures: string[] = [];
	for (const token of tokens) {
		try {
			const { kid } = decodeProtectedHeader(token);
			const keys = await keysFor(issuer, kid);
			const { payload } = await jwtVerify(token, createLocalJWKSet(keys), { issuer, audience });
			if (typeof payload.email === 'string') return payload.email;
			failures.push('no email claim');
		} catch (e) {
			failures.push(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
		}
	}
	console.warn('Access: token rejected', {
		method: request.method,
		path: new URL(request.url).pathname,
		hasHeader: !!header,
		hasCookie: !!cookie,
		failures
	});
	return null;
};
