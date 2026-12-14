// Runs in vite.config.ts at build time (Node), not in the app.
import { execSync } from 'node:child_process';
import { prFromSubject, type BuildInfo } from './info.js';

const git = (args: string) => {
	try {
		return execSync(`git ${args}`, {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		}).trim();
	} catch {
		return '';
	}
};

export const readBuildInfo = (env = process.env): BuildInfo => {
	// Cloudflare Workers Builds sets WORKERS_CI_COMMIT_SHA; locally ask git.
	const sha = env.WORKERS_CI_COMMIT_SHA || git('rev-parse HEAD');
	const subject = sha ? git(`log -1 --format=%s ${sha}`) : '';
	return { sha, pr: prFromSubject(subject), subject, builtAt: new Date().toISOString() };
};
