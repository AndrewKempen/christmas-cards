<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { page, updated } from '$app/state';
	import { beforeNavigate } from '$app/navigation';
	import { buildLink } from '#lib/build/info.js';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { reloadIfStale } from '#lib/stale-app.js';
	import { listSearch } from '#lib/list-return.svelte.js';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// A page left open across a deploy can fail to load code that was renamed; reload once.
	onMount(() => {
		const onPreloadError = (event: Event & { payload?: unknown }) => {
			if (reloadIfStale(event.payload)) event.preventDefault();
		};
		window.addEventListener('vite:preloadError', onPreloadError);
		return () => window.removeEventListener('vite:preloadError', onPreloadError);
	});

	// Once a newer version is deployed, turn the next link click into a full page load so it
	// runs the new code instead of mixing old and new.
	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) location.href = to.url.href;
	});

	const build = __BUILD_INFO__;
	const buildHref = buildLink(build);
	// Format the build time in the viewer's own time zone, which the server doesn't know.
	let builtAt = $state('');
	onMount(() => {
		builtAt = new Date(build.builtAt).toLocaleString(undefined, {
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	});

	const links = [
		{ path: '/' as const, label: 'List' },
		{ path: '/deliver' as const, label: 'Hand out' },
		{ path: '/print' as const, label: 'Print' },
		{ path: '/import' as const, label: 'Import' },
		{ path: '/settings' as const, label: 'Settings' }
	];
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Christmas Cards</title>
	<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
</svelte:head>

{#if page.url.pathname === '/deliver'}
	<!-- The hand-out page is used one-handed at church, so it has its own minimal header. -->
	{@render children()}
{:else}
	<div class="min-h-dvh">
		<header class="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
			<div class="mx-auto flex max-w-5xl items-center gap-2 px-4 py-3 sm:gap-4">
				<a href={resolve('/')} class="font-semibold whitespace-nowrap">
					🎄 <span class="hidden sm:inline">Christmas Cards</span>
					<span class="hidden min-[370px]:inline">{data.season}</span>
				</a>
				<nav class="ml-auto flex text-sm sm:gap-0.5">
					{#each links as link (link.path)}
						<!-- The list link keeps the list's filters, so coming back lands where you were. -->
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a
							href={resolve(link.path) + (link.path === '/' ? listSearch() : '')}
							class="rounded-md px-1.5 py-1.5 whitespace-nowrap hover:bg-accent sm:px-2.5"
							class:bg-accent={page.url.pathname === link.path}
							aria-current={page.url.pathname === link.path ? 'page' : undefined}
						>
							{link.label}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/each}
				</nav>
			</div>
		</header>
		<main class="mx-auto max-w-5xl px-4 py-4">
			{@render children()}
		</main>
		<footer
			class="mx-auto max-w-5xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs text-muted-foreground"
			title={build.subject}
		>
			Version
			{#if buildHref}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href={buildHref} class="hover:underline" target="_blank" rel="noreferrer">
					{build.pr ? `PR #${build.pr}` : build.sha.slice(0, 7)}
				</a>
			{:else}
				dev
			{/if}
			{#if build.pr}· {build.sha.slice(0, 7)}{/if}
			{#if builtAt}· deployed {builtAt}{/if}
		</footer>
	</div>
{/if}

{#if updated.current}
	<div
		role="status"
		class="fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-3 border-t bg-primary px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm text-primary-foreground"
	>
		A newer version of the app is live.
		<button
			type="button"
			class="rounded-md bg-primary-foreground px-3 py-1 font-medium text-primary"
			onclick={() => location.reload()}
		>
			Reload
		</button>
	</div>
{/if}
