<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount, tick } from 'svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import CloudOffIcon from '@lucide/svelte/icons/cloud-off';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SearchIcon from '@lucide/svelte/icons/search';
	import XIcon from '@lucide/svelte/icons/x';
	import {
		applyOp,
		enqueue,
		filterPeople,
		parseFilter,
		parseOp,
		searchPeople,
		type DeliverFilter,
		type DeliverOp,
		type DeliverPerson
	} from '#lib/deliver.js';
	import { realName } from '#lib/list.js';
	import { statusLabels } from '#lib/season.js';
	import { tagCounts } from '#lib/tags.js';
	import { cn } from '#lib/utils.js';
	import type { CardStatus } from '#lib/server/db/schema.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const STORE_KEY = 'deliver-outbox';
	const FILTER_KEY = 'deliver-filter';
	const isStatus = (s: unknown): s is CardStatus => typeof s === 'string' && s in statusLabels;

	let search = $state('');
	let input = $state<HTMLInputElement>();

	// Changes flow waiting -> sending -> saved. All three are shown on screen straight away;
	// "saved" ones are dropped once fresh data from the server includes them.
	let waiting = $state<DeliverOp[]>([]);
	let sending = $state<DeliverOp | null>(null);
	let saved = $state<{ op: DeliverOp; at: number }[]>([]);
	let problem = $state<null | 'offline' | 'signin'>(null);
	let attempts = 0;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let lastRefresh = Date.now();

	type Toast = { text: string; tone?: 'error'; undo?: () => void; key: number };
	let toast = $state<Toast | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | undefined;

	/** What each person's card was before this phone changed it, for undo. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- not shown, so needn't be reactive
	const before = new Map<string, { status: CardStatus; printRound: number | null }>();

	const people = $derived(
		[...saved.map((s) => s.op), ...(sending ? [sending] : []), ...waiting].reduce(
			applyOp,
			data.people
		)
	);

	// ---- Filters: a shorter list for e.g. church. Kept on this phone between visits. ----
	let filter = $state<DeliverFilter>({ tags: [], hideDelivered: false });
	let showFilters = $state(false);
	/**
	 * People marked on this visit stay on screen even when handed-out people are hidden,
	 * so the list doesn't jump under your finger and a wrong tap can be undone in place.
	 */
	let keep = $state<string[]>([]);
	const filtering = $derived(filter.tags.length > 0 || filter.hideDelivered);
	const allTags = $derived(tagCounts(people.map((p) => p.tags)));
	const inFilter = $derived(new Set([...filterPeople(people, filter).map((p) => p.id), ...keep]));
	const setFilter = (next: DeliverFilter) => {
		filter = next;
		keep = [];
		try {
			localStorage.setItem(FILTER_KEY, JSON.stringify(next));
		} catch {
			// Private browsing: the filter just won't be remembered.
		}
	};
	const toggleTag = (tag: string) =>
		setFilter({
			...filter,
			tags: filter.tags.includes(tag) ? filter.tags.filter((t) => t !== tag) : [...filter.tags, tag]
		});

	const matches = $derived(searchPeople(people, search));
	const results = $derived(matches.filter((p) => inFilter.has(p.id)));
	/** Typed-name matches the filters hide, shown below so nobody gets added twice. */
	const outside = $derived(search.trim() ? matches.filter((p) => !inFilter.has(p.id)) : []);
	const shownCount = $derived(people.filter((p) => inFilter.has(p.id)).length);
	const unsavedIds = $derived(
		new Set([...(sending ? [sending] : []), ...waiting].map((o) => o.id))
	);
	const unsavedCount = $derived(waiting.length + (sending ? 1 : 0));
	const deliveredCount = $derived(people.filter((p) => p.status === 'hand_delivered').length);
	const typedName = $derived(search.trim().replace(/\s+/g, ' '));
	const exactMatch = $derived(
		matches.some((p) => p.envelopeName.toLowerCase() === typedName.toLowerCase())
	);

	const nameOf = (id: string, fallback = 'That change') =>
		people.find((p) => p.id === id)?.envelopeName ??
		data.people.find((p) => p.id === id)?.envelopeName ??
		fallback;

	const showToast = (t: Omit<Toast, 'key'>, ms = 6000) => {
		clearTimeout(toastTimer);
		toast = { ...t, key: Date.now() };
		toastTimer = setTimeout(() => (toast = null), ms);
	};

	// ---- Saving, with retries for a patchy signal -------------------------------------

	const queue = (op: DeliverOp) => {
		waiting = enqueue(waiting, op);
		void pump();
	};

	/** Puts a failed op back at the front, unless something newer already replaces it. */
	const requeue = (op: DeliverOp) => {
		if (op.kind === 'set' && waiting.some((w) => w.kind === 'set' && w.id === op.id)) return;
		if (op.kind === 'add' && waiting.some((w) => w.kind === 'remove' && w.id === op.id)) {
			waiting = waiting.filter((w) => w.id !== op.id);
			return;
		}
		waiting = [op, ...waiting];
	};

	const scheduleRetry = () => {
		clearTimeout(retryTimer);
		attempts++;
		retryTimer = setTimeout(() => void pump(), Math.min(30_000, 1000 * 2 ** attempts));
	};

	const pump = async () => {
		if (sending || waiting.length === 0) return;
		const op = waiting[0];
		waiting = waiting.slice(1);
		sending = op;
		let res: Response;
		try {
			res = await fetch('/api/deliver', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(op),
				// Cloudflare Access answers an expired sign-in with a redirect to its login page.
				redirect: 'manual',
				signal: AbortSignal.timeout(15_000)
			});
		} catch {
			sending = null;
			requeue(op);
			problem = 'offline';
			scheduleRetry();
			return;
		}
		sending = null;
		if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
			requeue(op);
			problem = 'signin';
			return;
		}
		if (res.ok) {
			saved = [...saved, { op, at: Date.now() }];
			problem = null;
			attempts = 0;
			void pump();
			return;
		}
		if (res.status >= 500 || res.status === 408 || res.status === 429) {
			requeue(op);
			problem = 'offline';
			scheduleRetry();
			return;
		}
		// The server refused it (e.g. the person was deleted on the other phone): drop it.
		const message = await res
			.json()
			.then((b) => (b as { message?: string }).message)
			.catch(() => undefined);
		showToast({ text: `Couldn’t save ${nameOf(op.id)}. ${message ?? ''}`, tone: 'error' }, 10_000);
		void refresh();
		void pump();
	};

	/** Fetches the latest list (e.g. changes from the other phone) when nothing is in flight. */
	const refresh = async () => {
		const started = Date.now();
		lastRefresh = started;
		await invalidateAll();
		saved = saved.filter((s) => s.at >= started);
	};

	const retryNow = () => {
		attempts = 0;
		clearTimeout(retryTimer);
		void pump();
	};

	onMount(() => {
		try {
			filter = parseFilter(JSON.parse(localStorage.getItem(FILTER_KEY) ?? '{}'));
		} catch {
			localStorage.removeItem(FILTER_KEY);
		}
		try {
			const stored: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]');
			if (Array.isArray(stored) && stored.length) {
				waiting = stored.map((o) => parseOp(o, isStatus)).filter((o): o is DeliverOp => o !== null);
				void pump();
			}
		} catch {
			localStorage.removeItem(STORE_KEY);
		}

		const onVisible = () => {
			if (document.visibilityState !== 'visible') return;
			if (unsavedCount) retryNow();
			else if (Date.now() - lastRefresh > 20_000) void refresh();
		};
		window.addEventListener('online', retryNow);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.removeEventListener('online', retryNow);
			document.removeEventListener('visibilitychange', onVisible);
			clearTimeout(retryTimer);
			clearTimeout(toastTimer);
		};
	});

	// Keep unsent changes on the phone, so closing the tab or reloading doesn't lose them.
	$effect(() => {
		const pending = [...(sending ? [sending] : []), ...waiting];
		if (pending.length) localStorage.setItem(STORE_KEY, JSON.stringify(pending));
		else localStorage.removeItem(STORE_KEY);
	});

	// ---- Taps -----------------------------------------------------------------------------

	const nextPerson = async () => {
		search = '';
		await tick();
		input?.focus();
	};

	const setStatus = (p: DeliverPerson, status: CardStatus, printRound: number | null) =>
		queue({ kind: 'set', id: p.id, status, printRound });

	const tap = (p: DeliverPerson) => {
		if (p.status !== 'hand_delivered') {
			const prev = { status: p.status, printRound: p.printRound };
			before.set(p.id, prev);
			if (filtering && !keep.includes(p.id)) keep = [...keep, p.id];
			setStatus(p, 'hand_delivered', null);
			showToast({
				text: `${p.envelopeName} handed out`,
				undo: () => {
					setStatus(p, prev.status, prev.printRound);
					showToast({ text: `Undone: ${p.envelopeName}` }, 2500);
				}
			});
			void nextPerson();
		} else {
			const prev = before.get(p.id) ?? { status: 'pending' as const, printRound: null };
			setStatus(p, prev.status, prev.printRound);
			showToast({
				text: `${p.envelopeName} unmarked`,
				undo: () => setStatus(p, 'hand_delivered', null)
			});
		}
	};

	const quickAdd = () => {
		const name = typedName;
		if (!name) return;
		const id = crypto.randomUUID();
		const tags = filter.tags;
		queue(tags.length ? { kind: 'add', id, name, tags } : { kind: 'add', id, name });
		if (filtering) keep = [...keep, id];
		showToast({
			text: `Added ${name}, handed out`,
			undo: () => {
				queue({ kind: 'remove', id });
				showToast({ text: `Removed ${name}` }, 2500);
			}
		});
		void nextPerson();
	};

	const onKeydown = (e: KeyboardEvent) => {
		// Enter marks the only match, or adds the name if nobody matches.
		if (e.key !== 'Enter' || !typedName) return;
		e.preventDefault();
		if (results.length === 1 && results[0].status !== 'hand_delivered') tap(results[0]);
		else if (results.length === 0 && outside.length === 0) quickAdd();
	};
</script>

{#snippet row(p: DeliverPerson)}
	{@const done = p.status === 'hand_delivered'}
	{@const unsaved = unsavedIds.has(p.id)}
	<li>
		<button
			type="button"
			onclick={() => tap(p)}
			aria-pressed={done}
			class={cn(
				'flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-accent',
				done && 'bg-emerald-50/60'
			)}
		>
			<span class="min-w-0 flex-1">
				<span class="block text-lg leading-snug font-medium break-words">
					{p.envelopeName}
					{#if realName(p)}
						<span class="text-base font-normal whitespace-nowrap text-muted-foreground">
							({realName(p)})
						</span>
					{/if}
				</span>
				<span class="block truncate text-sm">
					{#if unsaved}
						<span class={problem ? 'text-amber-700' : 'text-muted-foreground'}>
							{problem ? 'Not saved yet' : 'Saving…'}
						</span>
					{:else if done}
						<span class="text-emerald-700">Handed out</span>
					{:else if p.status !== 'pending'}
						<span class="text-muted-foreground">{statusLabels[p.status]}</span>
					{/if}
					{#if !p.hasAddress}
						<span class="text-amber-700">
							{unsaved || done || p.status !== 'pending' ? ' · ' : ''}No address
						</span>
					{:else if p.city}
						<span class="text-muted-foreground">
							{unsaved || done || p.status !== 'pending' ? ' · ' : ''}{p.city}
						</span>
					{/if}
				</span>
			</span>
			<span
				class={cn(
					'flex size-11 shrink-0 items-center justify-center rounded-full border-2',
					done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-border'
				)}
				aria-hidden="true"
			>
				{#if unsaved && !problem}
					<LoaderIcon class={cn('size-5 animate-spin', !done && 'text-muted-foreground')} />
				{:else if done}
					<CheckIcon class="size-6" strokeWidth={3} />
				{/if}
			</span>
		</button>
	</li>
{/snippet}

<svelte:head>
	<title>Hand out cards</title>
	<link rel="manifest" href="/deliver.webmanifest" crossorigin="use-credentials" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-title" content="Hand out" />
	<meta name="theme-color" content="#14532d" />
	<link rel="apple-touch-icon" href="/icons/hand-out-180.png" />
</svelte:head>

<div class="mx-auto min-h-dvh max-w-xl pb-40">
	<div
		class="sticky top-0 z-10 space-y-2 border-b bg-background/95 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-3 backdrop-blur"
	>
		<div class="flex items-center gap-2">
			<a
				href={resolve('/')}
				class="-ml-1 flex items-center gap-1 rounded-md p-1.5 text-sm text-muted-foreground"
			>
				<ArrowLeftIcon class="size-4" /> List
			</a>
			<h1 class="font-semibold">Hand out cards</h1>
			<span class="ml-auto text-sm text-muted-foreground" aria-live="polite">
				<span class="font-semibold text-emerald-700">{deliveredCount}</span> handed out
			</span>
		</div>

		<div class="relative">
			<SearchIcon
				class="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
			/>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				bind:this={input}
				bind:value={search}
				onkeydown={onKeydown}
				type="text"
				inputmode="search"
				enterkeyhint="done"
				autocomplete="off"
				autocapitalize="words"
				autocorrect="off"
				spellcheck="false"
				autofocus
				placeholder="Type a name"
				aria-label="Search names"
				class="h-14 w-full rounded-xl border-2 bg-background pr-12 pl-11 text-xl outline-none focus:border-primary"
			/>
			{#if search}
				<button
					type="button"
					class="absolute top-1/2 right-1.5 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground"
					onclick={() => void nextPerson()}
					aria-label="Clear search"
				>
					<XIcon class="size-5" />
				</button>
			{/if}
		</div>

		<div class="flex items-center gap-2 text-sm">
			<button
				type="button"
				class={cn(
					'flex min-h-10 items-center gap-1.5 rounded-full border px-3 font-medium',
					filtering ? 'border-primary bg-primary text-primary-foreground' : 'bg-background'
				)}
				aria-expanded={showFilters}
				aria-controls="hand-out-filters"
				onclick={() => (showFilters = !showFilters)}
			>
				<SlidersHorizontalIcon class="size-4" />
				Filter
				<ChevronDownIcon class={cn('size-4 transition-transform', showFilters && 'rotate-180')} />
			</button>
			{#if filtering}
				<span class="min-w-0 flex-1 truncate text-muted-foreground">
					{[...filter.tags, ...(filter.hideDelivered ? ['still to hand out'] : [])].join(' · ')}
				</span>
				<span class="shrink-0 text-muted-foreground">{shownCount} of {people.length}</span>
				<button
					type="button"
					class="-mr-1 flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground"
					onclick={() => setFilter({ tags: [], hideDelivered: false })}
					aria-label="Clear filters"
				>
					<XIcon class="size-5" />
				</button>
			{:else}
				<span class="text-muted-foreground">Everyone ({people.length})</span>
			{/if}
		</div>

		{#if showFilters}
			<div id="hand-out-filters" class="space-y-3 rounded-xl border bg-muted/40 p-3">
				{#if allTags.length}
					<div class="space-y-1.5">
						<p class="text-xs font-medium text-muted-foreground">
							Only people tagged (pick one or more)
						</p>
						<div class="flex flex-wrap gap-2" role="group" aria-label="Tags">
							{#each allTags as t (t.tag)}
								{@const on = filter.tags.includes(t.tag)}
								<button
									type="button"
									aria-pressed={on}
									onclick={() => toggleTag(t.tag)}
									class={cn(
										'flex min-h-10 items-center gap-1 rounded-full border px-3.5 text-base',
										on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background'
									)}
								>
									{#if on}<CheckIcon class="size-4" />{/if}
									{t.tag}
									<span class={on ? 'opacity-80' : 'text-muted-foreground'}>{t.count}</span>
								</button>
							{/each}
						</div>
					</div>
				{:else}
					<p class="text-sm text-muted-foreground">
						Nobody has a tag yet. Add tags like “Church” from the main list.
					</p>
				{/if}
				<label class="flex min-h-11 items-center gap-3 text-base">
					<input
						type="checkbox"
						class="size-5 accent-primary"
						checked={filter.hideDelivered}
						onchange={(e) => setFilter({ ...filter, hideDelivered: e.currentTarget.checked })}
					/>
					Hide people already handed out
				</label>
				<button
					type="button"
					class="w-full rounded-lg bg-primary py-2.5 font-medium text-primary-foreground"
					onclick={() => (showFilters = false)}
				>
					Show {shownCount}
					{shownCount === 1 ? 'person' : 'people'}
				</button>
			</div>
		{/if}

		{#if problem === 'signin'}
			<div class="flex items-center gap-2 rounded-lg bg-red-50 p-2.5 text-sm text-red-900">
				<span class="flex-1">
					Your sign-in ran out. {unsavedCount} change{unsavedCount === 1 ? ' is' : 's are'} kept on this
					phone and will save after you sign in again.
				</span>
				<button
					class="rounded-md bg-red-900 px-3 py-2 font-medium text-white"
					onclick={() => location.reload()}
				>
					Sign in
				</button>
			</div>
		{:else if problem === 'offline' && unsavedCount}
			<div class="flex items-center gap-2 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">
				<CloudOffIcon class="size-4 shrink-0" />
				<span class="flex-1">
					No signal. {unsavedCount} change{unsavedCount === 1 ? '' : 's'} waiting on this phone, will
					send automatically.
				</span>
				<button class="rounded-md px-2 py-1 font-medium underline" onclick={retryNow}>Retry</button>
			</div>
		{/if}
	</div>

	<ul class="divide-y">
		{#each results as p (p.id)}
			{@render row(p)}
		{/each}
	</ul>

	{#if filtering && !typedName && results.length === 0}
		<p class="px-4 py-6 text-center text-muted-foreground">
			Nobody left with these filters.
			<button
				type="button"
				class="font-medium underline"
				onclick={() => setFilter({ tags: [], hideDelivered: false })}
			>
				Show everyone
			</button>
		</p>
	{/if}

	{#if outside.length}
		<p class="border-t bg-muted/40 px-4 pt-4 pb-2 text-sm text-muted-foreground">
			Also matching, but outside your filters
		</p>
		<ul class="divide-y border-b">
			{#each outside as p (p.id)}
				{@render row(p)}
			{/each}
		</ul>
	{/if}

	{#if typedName && !exactMatch}
		<div class="px-3 pt-3">
			{#if results.length === 0 && outside.length === 0}
				<p class="px-1 pb-2 text-sm text-muted-foreground">Nobody called “{typedName}” yet.</p>
			{/if}
			<button
				type="button"
				onclick={quickAdd}
				class="flex min-h-16 w-full items-center gap-3 rounded-xl border-2 border-dashed border-emerald-600 px-4 py-3 text-left text-emerald-900 active:bg-emerald-50"
			>
				<PlusIcon class="size-6 shrink-0" />
				<span class="min-w-0 flex-1">
					<span class="block truncate text-lg font-medium">Add “{typedName}”</span>
					<span class="block text-sm">
						Marks them handed out{filter.tags.length ? `, tagged ${filter.tags.join(', ')}` : ''}.
						Add the address later.
					</span>
				</span>
			</button>
		</div>
	{/if}
</div>

{#if toast}
	{#key toast.key}
		<div
			class="fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
			role="status"
		>
			<div
				class={cn(
					'mx-auto flex max-w-xl items-center gap-3 rounded-xl px-4 py-3 text-white shadow-lg',
					toast.tone === 'error' ? 'bg-red-800' : 'bg-neutral-900'
				)}
			>
				<span class="min-w-0 flex-1 text-base">{toast.text}</span>
				{#if toast.undo}
					<button
						type="button"
						class="-my-1 rounded-lg bg-white/15 px-4 py-2.5 text-base font-semibold"
						onclick={() => {
							const undo = toast?.undo;
							toast = null;
							undo?.();
						}}
					>
						Undo
					</button>
				{:else}
					<button
						type="button"
						class="-my-1 flex size-10 items-center justify-center"
						onclick={() => (toast = null)}
						aria-label="Dismiss"
					>
						<XIcon class="size-5" />
					</button>
				{/if}
			</div>
		</div>
	{/key}
{/if}
