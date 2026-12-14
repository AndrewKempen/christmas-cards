/** What was deployed: filled in at build time (see vite.config.ts) and shown in the footer. */
export type BuildInfo = {
	/** Full commit SHA, or '' when built outside git (then there is nothing to link to). */
	sha: string;
	/** Pull request number taken from the commit message, if it was a PR merge. */
	pr: number | null;
	/** First line of the commit message. */
	subject: string;
	/** When the build ran, as an ISO timestamp. Deploys run straight after the build. */
	builtAt: string;
};

export const REPO_URL = 'https://github.com/AndrewKempen/christmas-cards';

/** "Merge pull request #19 from …" (merge commit) or "Fix the thing (#19)" (squash merge). */
export const prFromSubject = (subject: string): number | null => {
	const m = /^Merge pull request #(\d+)\b/.exec(subject) ?? /\(#(\d+)\)\s*$/.exec(subject);
	return m ? Number(m[1]) : null;
};

export const buildLink = (info: BuildInfo): string | null =>
	info.pr ? `${REPO_URL}/pull/${info.pr}` : info.sha ? `${REPO_URL}/commit/${info.sha}` : null;
