import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { readBuildInfo } from './src/lib/build/read.js';

const build = readBuildInfo();

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Workers AI (address from a photo) only runs on Cloudflare, so in `pnpm dev` it needs
			// `wrangler login`. It's off unless you run `pnpm dev:ai`, so dev works without an account.
			adapter: adapter({ platformProxy: { remoteBindings: process.env.CF_REMOTE === '1' } }),
			// Open pages check for a newer deploy every minute (and on focus) and offer a reload.
			version: { name: build.sha || build.builtAt, pollInterval: 60_000 }
		})
	],
	// Shown in the footer so you can tell which change is live.
	define: { __BUILD_INFO__: JSON.stringify(build) },
	// Keep a single copy of SvelteKit on the server in dev. If Vite pre-bundles it, `redirect()`
	// and `fail()` from route files aren't recognised by SvelteKit's own runtime and become 500s.
	ssr: { optimizeDeps: { exclude: ['@sveltejs/kit'] } },
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
