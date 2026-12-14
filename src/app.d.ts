// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { Db } from '#lib/server/db/index.js';

declare global {
	/** What was deployed, set at build time in vite.config.ts. */
	const __BUILD_INFO__: import('#lib/build/info.js').BuildInfo;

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
