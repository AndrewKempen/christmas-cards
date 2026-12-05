import { createRemoteJWKSet, jwtVerify } from 'jose';

/**
 * Verifies the Cloudflare Access token on a request and returns the signed-in email.
 * Cloudflare Access sits in front of the Worker and only lets in the emails in its
 * policy; checking the token here makes sure nobody can reach the Worker around it
 * (for example through the workers.dev URL if Access isn't applied there).
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */
const jwksByTeam = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export const verifyAccessRequest = async (
	request: Request,
	teamDomain: string,
	audience: string
): Promise<string | null> => {
	const token =
		request.headers.get('cf-access-jwt-assertion') ??
		request.headers.get('cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
	if (!token) return null;

	const issuer = `https://${teamDomain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
	let jwks = jwksByTeam.get(issuer);
	if (!jwks) {
		jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
		jwksByTeam.set(issuer, jwks);
	}

	try {
		const { payload } = await jwtVerify(token, jwks, { issuer, audience });
		return typeof payload.email === 'string' ? payload.email : null;
	} catch {
		return null;
	}
};
