import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` only needs the schema. Migrations are applied with wrangler
// (`pnpm db:migrate:local` / `pnpm db:migrate:remote`). The d1-http credentials are only
// needed if you want to use `drizzle-kit studio` against the remote database.
export default defineConfig({
	schema: './src/lib/server/db/schema.ts',
	out: './drizzle',
	dialect: 'sqlite',
	...(process.env.CLOUDFLARE_D1_TOKEN
		? {
				driver: 'd1-http',
				dbCredentials: {
					accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
					databaseId: process.env.CLOUDFLARE_DATABASE_ID!,
					token: process.env.CLOUDFLARE_D1_TOKEN
				}
			}
		: {}),
	verbose: true,
	strict: true
});
