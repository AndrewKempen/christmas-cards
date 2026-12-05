// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { Db } from '#lib/server/db/index.js';

declare global {
	namespace App {
		interface Locals {
			/** Email of the signed-in person, from Cloudflare Access. */
			userEmail: string;
			db: Db;
		}
		interface Platform {
			env: Env;
			ctx: ExecutionContext;
			caches: CacheStorage;
			cf?: IncomingRequestCfProperties;
		}
	}
}

export {};
