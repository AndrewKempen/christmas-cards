<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { reloadIfStale } from '#lib/stale-app.js';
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
						<a
							href={resolve(link.path)}
							class="rounded-md px-1.5 py-1.5 whitespace-nowrap hover:bg-accent sm:px-2.5"
							class:bg-accent={page.url.pathname === link.path}
							aria-current={page.url.pathname === link.path ? 'page' : undefined}
						>
							{link.label}
						</a>
					{/each}
				</nav>
			</div>
		</header>
		<main class="mx-auto max-w-5xl px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
			{@render children()}
		</main>
	</div>
{/if}
