/**
 * Google sign-in (OAuth) and the People API calls used by the contacts sync.
 * https://developers.google.com/people/api/rest
 */
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import type { Db } from './db/index.js';
import { googleAccount } from './db/schema.js';
import { PERSON_FIELDS, UPDATE_FIELDS, type GPerson } from '#lib/google-sync.js';

const ACCOUNT_ID = 'default';
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/contacts'];
const CONTACTS_SCOPE = SCOPES[2];
const API = 'https://people.googleapis.com/v1';

export class GoogleError extends Error {
	constructor(
		message: string,
		/** True when the person needs to connect their Google account again. */
		readonly reconnect = false
	) {
		super(message);
	}
}

export const googleConfig = () => {
	const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = env as {
		GOOGLE_CLIENT_ID?: string;
		GOOGLE_CLIENT_SECRET?: string;
	};
	return clientId && clientSecret ? { clientId, clientSecret } : null;
};

const requireConfig = () => {
	const config = googleConfig();
	if (!config) throw new GoogleError('Google sign-in is not set up. See the README.');
	return config;
};

export const STATE_COOKIE = 'google_oauth_state';

export const redirectUri = (origin: string) => `${origin}/settings/google/callback`;

// ---------------------------------------------------------------------------------------
// Tokens are stored encrypted, with a key derived from the client secret. Changing the
// secret just means connecting again.

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const tokenKey = async () => {
	const material = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(requireConfig().clientSecret),
		'HKDF',
		false,
		['deriveKey']
	);
	return crypto.subtle.deriveKey(
		{
			name: 'HKDF',
			hash: 'SHA-256',
			salt: new TextEncoder().encode('christmas-cards'),
			info: new TextEncoder().encode('google-token')
		},
		material,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
};

const encrypt = async (text: string) => {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv },
		await tokenKey(),
		new TextEncoder().encode(text)
	);
	return `${b64(iv)}.${b64(new Uint8Array(data))}`;
};

const decrypt = async (stored: string) => {
	const [iv, data] = stored.split('.');
	try {
		const plain = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: unb64(iv) },
			await tokenKey(),
			unb64(data)
		);
		return new TextDecoder().decode(plain);
	} catch {
		throw new GoogleError('The saved Google sign-in can no longer be read.', true);
	}
};

// ---------------------------------------------------------------------------------------
// OAuth

export const authUrl = (origin: string, state: string) => {
	const { clientId } = requireConfig();
	const params = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri(origin),
		response_type: 'code',
		scope: SCOPES.join(' '),
		access_type: 'offline',
		// Always ask, so Google returns a refresh token even if access was granted before.
		prompt: 'consent',
		include_granted_scopes: 'true',
		state
	});
	return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
};

type TokenResponse = {
	access_token: string;
	expires_in: number;
	refresh_token?: string;
	scope?: string;
	id_token?: string;
	error?: string;
	error_description?: string;
};

const tokenRequest = async (body: Record<string, string>) => {
	const { clientId, clientSecret } = requireConfig();
	const res = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...body })
	});
	const json = (await res.json().catch(() => ({}))) as TokenResponse;
	return { ok: res.ok, json };
};

/** Finishes sign-in: swaps the code for tokens and saves them. */
export const connectAccount = async (db: Db, origin: string, code: string, by: string) => {
	const { ok, json } = await tokenRequest({
		grant_type: 'authorization_code',
		code,
		redirect_uri: redirectUri(origin)
	});
	if (!ok)
		throw new GoogleError(json.error_description || json.error || 'Google refused the sign-in.');
	if (!json.scope?.split(' ').includes(CONTACTS_SCOPE)) {
		throw new GoogleError(
			'Google didn\'t give access to contacts. Connect again and leave the "contacts" box ticked.'
		);
	}
	if (!json.refresh_token)
		throw new GoogleError('Google did not return a refresh token. Try again.');

	// The id token came straight from Google over TLS, so its claims can be read directly.
	let email = '';
	try {
		const payload = JSON.parse(
			atob(json.id_token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
		) as { email?: string };
		email = payload.email ?? '';
	} catch {
		// Not fatal: the email is only shown on the page.
	}

	const values = {
		email: email || 'Google account',
		refreshToken: await encrypt(json.refresh_token),
		accessToken: await encrypt(json.access_token),
		accessTokenExpiresAt: new Date(Date.now() + (json.expires_in - 60) * 1000),
		updatedBy: by
	};
	const [existing] = await db.select().from(googleAccount).where(eq(googleAccount.id, ACCOUNT_ID));
	await db
		.insert(googleAccount)
		.values({ id: ACCOUNT_ID, ...values })
		.onConflictDoUpdate({ target: googleAccount.id, set: values });
	return { email, changedAccount: !!existing && existing.email !== values.email };
};

export const getAccount = async (db: Db) => {
	const [row] = await db.select().from(googleAccount).where(eq(googleAccount.id, ACCOUNT_ID));
	return row ?? null;
};

export const disconnectAccount = async (db: Db) => {
	const account = await getAccount(db);
	if (!account) return;
	try {
		const token = await decrypt(account.refreshToken);
		await fetch('https://oauth2.googleapis.com/revoke', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ token })
		});
	} catch {
		// Revoking is a courtesy; forget the account either way.
	}
	await db.delete(googleAccount).where(eq(googleAccount.id, ACCOUNT_ID));
};

const accessToken = async (db: Db) => {
	const account = await getAccount(db);
	if (!account) throw new GoogleError('No Google account is connected.', true);
	if (
		account.accessToken &&
		account.accessTokenExpiresAt &&
		account.accessTokenExpiresAt.getTime() > Date.now()
	) {
		return decrypt(account.accessToken);
	}
	const { ok, json } = await tokenRequest({
		grant_type: 'refresh_token',
		refresh_token: await decrypt(account.refreshToken)
	});
	if (!ok) {
		const expired = json.error === 'invalid_grant';
		throw new GoogleError(
			expired
				? 'Google has signed the app out. Please connect your Google account again.'
				: `Google sign-in failed: ${json.error_description || json.error || 'unknown error'}`,
			expired
		);
	}
	await db
		.update(googleAccount)
		.set({
			accessToken: await encrypt(json.access_token),
			accessTokenExpiresAt: new Date(Date.now() + (json.expires_in - 60) * 1000)
		})
		.where(eq(googleAccount.id, ACCOUNT_ID));
	return json.access_token;
};

// ---------------------------------------------------------------------------------------
// People API

export type PeopleApi = ReturnType<typeof peopleApi>;

export const peopleApi = (token: string) => {
	const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
		const res = await fetch(`${API}/${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${token}`,
				'content-type': 'application/json',
				...init.headers
			}
		});
		if (!res.ok) {
			const body = (await res.json().catch(() => null)) as {
				error?: { message?: string; status?: string };
			} | null;
			const reconnect = res.status === 401 || body?.error?.status === 'PERMISSION_DENIED';
			throw new GoogleError(
				`Google Contacts said: ${body?.error?.message ?? res.statusText} (${res.status})`,
				reconnect
			);
		}
		return res.json<T>();
	};
	const post = <T>(path: string, body: unknown) =>
		call<T>(path, { method: 'POST', body: JSON.stringify(body) });

	return {
		/** Every contact, with the fields we sync. Usually one or two requests. */
		async listContacts() {
			const people: GPerson[] = [];
			let pageToken = '';
			for (let page = 0; page < 20; page++) {
				const params = new URLSearchParams({ personFields: PERSON_FIELDS, pageSize: '1000' });
				if (pageToken) params.set('pageToken', pageToken);
				const res = await call<{ connections?: GPerson[]; nextPageToken?: string }>(
					`people/me/connections?${params}`
				);
				people.push(...(res.connections ?? []));
				if (!res.nextPageToken) break;
				pageToken = res.nextPageToken;
			}
			return people;
		},

		/** Updates up to 200 contacts per request. Returns the updated contacts by resource name. */
		async updateContacts(people: GPerson[]) {
			const out = new Map<string, GPerson | { error: string }>();
			for (let i = 0; i < people.length; i += 200) {
				const chunk = people.slice(i, i + 200);
				const res = await post<{
					updateResult?: Record<
						string,
						{ person?: GPerson; httpStatusCode?: number; status?: { message?: string } }
					>;
				}>('people:batchUpdateContacts', {
					contacts: Object.fromEntries(chunk.map((p): [string, GPerson] => [p.resourceName!, p])),
					updateMask: UPDATE_FIELDS,
					readMask: PERSON_FIELDS
				});
				for (const p of chunk) {
					const r = res.updateResult?.[p.resourceName!];
					out.set(
						p.resourceName!,
						r?.person ? r.person : { error: r?.status?.message ?? 'Google did not update it' }
					);
				}
			}
			return out;
		},

		/** Creates up to 200 contacts per request, in the same order as given. */
		async createContacts(people: GPerson[]) {
			const out: (GPerson | { error: string })[] = [];
			for (let i = 0; i < people.length; i += 200) {
				const chunk = people.slice(i, i + 200);
				const res = await post<{
					createdPeople?: { person?: GPerson; status?: { message?: string } }[];
				}>('people:batchCreateContacts', {
					contacts: chunk.map((contactPerson) => ({ contactPerson })),
					readMask: PERSON_FIELDS
				});
				chunk.forEach((_, j) => {
					const r = res.createdPeople?.[j];
					out.push(
						r?.person?.resourceName ? r.person : { error: r?.status?.message ?? 'Not created' }
					);
				});
			}
			return out;
		}
	};
};

export const connectPeople = async (db: Db) => peopleApi(await accessToken(db));
