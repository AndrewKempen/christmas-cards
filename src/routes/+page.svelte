<script lang="ts">
	import { deserialize, enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SearchIcon from '@lucide/svelte/icons/search';
	import TagIcon from '@lucide/svelte/icons/tag';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import {
		NO_TAG,
		filterRecipients,
		hasAddress,
		queryFromParams,
		queryToParams,
		realName,
		sortOptions,
		type ListQuery,
		type StatusFilter
	} from '#lib/list.js';
	import { formatAddress, statusLabels } from '#lib/season.js';
	import { mergeTags, removeTags, sameTag, splitTags, tagCounts } from '#lib/tags.js';
	import { cn } from '#lib/utils.js';
	import type { CardStatus } from '#lib/server/db/schema.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let query = $state<ListQuery>(untrack(() => queryFromParams(page.url.searchParams)));
	let selecting = $state(false);
	let selected = $state<string[]>([]);
	let busy = $state(false);

	// Keep the filters in the address bar so Back and refresh keep your place.
	$effect(() => {
		const params = queryToParams(query).toString();
		if (params !== page.url.searchParams.toString()) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- path is resolved, only the query is added
			void goto(resolve('/') + (params ? `?${params}` : ''), { replace: true, shallow: true });
		}
	});

	// Whose tags are open for editing in the list, and tag changes still being saved.
	let tagging = $state<string | null>(null);
	let pendingTags = $state<Record<string, string[]>>({});
	let rowNewTag = $state('');
	let tagError = $state('');
	const tagsOf = (r: { id: string; tags: string[] }) => pendingTags[r.id] ?? r.tags;

	const visible = $derived(filterRecipients(data.recipients, query, tagging));
	const statusOrder: CardStatus[] = [
		'pending',
		'to_mail',
		'mailed',
		'returned',
		'hand_delivered',
		'skipped'
	];
	// "Mail came back" only shows once someone's card has come back.
	const chips = $derived(
		(['all', ...statusOrder] as const).filter(
			(s) => s !== 'returned' || counts.returned > 0 || query.status === s
		)
	);
	const counts = $derived.by(() => {
		const c: Record<StatusFilter, number> = {
			all: data.recipients.length,
			pending: 0,
			hand_delivered: 0,
			to_mail: 0,
			mailed: 0,
			returned: 0,
			skipped: 0
		};
		for (const r of data.recipients) c[r.status]++;
		return c;
	});
	const rounds = $derived(
		[...new Set(data.recipients.map((r) => r.printRound).filter((n) => n !== null))].sort(
			(a, b) => a - b
		)
	);
	const nextRound = $derived((rounds.at(-1) ?? 0) + 1);
	const tags = $derived(tagCounts(data.recipients.map((r) => r.tags)));
	const untagged = $derived(data.recipients.filter((r) => r.tags.length === 0).length);
	const selectedTags = $derived(
		tagCounts(data.recipients.filter((r) => selected.includes(r.id)).map((r) => r.tags))
	);
	const missingAddress = $derived(data.recipients.filter((r) => !hasAddress(r)).length);
	const isFiltered = $derived(
		query.search !== '' ||
			query.status !== 'all' ||
			query.round !== 'any' ||
			query.tag !== '' ||
			query.noAddress
	);

	const statusTone: Record<CardStatus, string> = {
		pending: 'border-border bg-background',
		to_mail: 'border-amber-300 bg-amber-50 text-amber-900',
		mailed: 'border-emerald-300 bg-emerald-50 text-emerald-900',
		returned: 'border-red-300 bg-red-50 text-red-900',
		hand_delivered: 'border-sky-300 bg-sky-50 text-sky-900',
		skipped: 'border-border bg-muted text-muted-foreground'
	};

	const toggle = (id: string) => {
		selected = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
	};
	const selectAllVisible = () => {
		const ids = visible.map((r) => r.id);
		selected = ids.every((id) => selected.includes(id)) ? [] : ids;
	};
	const stopSelecting = () => {
		selecting = false;
		selected = [];
	};
	const clearFilters = () => {
		query = { ...query, search: '', status: 'all', round: 'any', tag: '', noAddress: false };
	};

	// The bulk bar's tag menu: "add:Family", "remove:Family" or "new" (asks for a name).
	let tagAction = $state('');
	let tagValue = $state('');
	let newTag = $state('');
	let addingTag = $state(false);
	let tagForm = $state<HTMLFormElement>();
	const submitTag = async (action: 'addTag' | 'removeTag', tag: string) => {
		tagAction = action;
		tagValue = tag;
		await tick(); // let the hidden inputs pick up the new values
		tagForm?.requestSubmit();
	};
	const onTagMenu = (event: Event) => {
		const select = event.currentTarget as HTMLSelectElement;
		const choice = select.value;
		select.value = '';
		if (choice === 'new') addingTag = true;
		else if (choice.startsWith('add:')) void submitTag('addTag', choice.slice(4));
		else if (choice.startsWith('remove:')) void submitTag('removeTag', choice.slice(7));
	};
	const openTags = (id: string) => {
		tagging = tagging === id ? null : id;
		rowNewTag = '';
		tagError = '';
	};

	/** Adds or removes one tag for one person straight from the list, showing it right away. */
	const setPersonTag = async (r: { id: string; tags: string[] }, tag: string, add: boolean) => {
		const before = tagsOf(r);
		pendingTags[r.id] = add ? mergeTags(before, [tag]) : removeTags(before, [tag]);
		tagError = '';
		const body = new FormData();
		body.set('id', r.id);
		body.set('action', add ? 'addTag' : 'removeTag');
		body.set('value', tag);
		try {
			const res = await fetch('?/tags', {
				method: 'POST',
				body,
				headers: { 'x-sveltekit-action': 'true' }
			});
			const result = deserialize(await res.text());
			if (result.type !== 'success') throw new Error();
			await invalidateAll();
		} catch {
			tagError = 'Couldn’t save that tag. Please try again.';
		}
		delete pendingTags[r.id];
	};

	const addRowTag = (r: { id: string; tags: string[] }) => {
		const [typed] = splitTags(rowNewTag);
		if (!typed) return;
		// Reuse the existing spelling when someone types "family" and "Family" exists.
		const tag = tags.find((t) => sameTag(t.tag, typed))?.tag ?? typed;
		rowNewTag = '';
		void setPersonTag(r, tag, true);
	};

	const addNewTag = () => {
		const [tag] = splitTags(newTag);
		if (!tag) return;
		void submitTag('addTag', tag);
		newTag = '';
		addingTag = false;
	};

	const submitOnChange = (event: Event) => {
		(event.currentTarget as HTMLSelectElement).form?.requestSubmit();
	};

	const enhanceCards = () => {
		busy = true;
		return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			busy = false;
			selected = [];
		};
	};
</script>

{#if data.recipients.length === 0}
	<Card.Root>
		<Card.Header>
			<Card.Title>No recipients yet</Card.Title>
			<Card.Description>Import your spreadsheet, or add people one at a time.</Card.Description>
		</Card.Header>
		<Card.Footer class="gap-2">
			<Button href={resolve('/import')}>Import spreadsheet</Button>
			<Button variant="outline" href={resolve('/recipients/new')}>Add someone</Button>
		</Card.Footer>
	</Card.Root>
{:else}
	<div class="space-y-3 {selected.length ? 'pb-28' : ''}">
		<div class="flex gap-2">
			<div class="relative flex-1">
				<SearchIcon
					class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					type="search"
					placeholder="Search names and addresses"
					class="pl-8"
					bind:value={query.search}
					aria-label="Search"
				/>
			</div>
			<Button href={resolve('/recipients/new')} aria-label="Add someone">
				<PlusIcon /> <span class="hidden sm:inline">Add</span>
			</Button>
		</div>

		{#if missingAddress && !query.noAddress}
			<button
				type="button"
				class="flex w-full items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm text-amber-900"
				onclick={() => (query = { ...query, noAddress: true, status: 'all' })}
			>
				<span class="flex-1">
					{missingAddress}
					{missingAddress === 1 ? 'person needs' : 'people need'} an address
				</span>
				<span class="font-medium underline">Show</span>
			</button>
		{/if}

		<div class="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Status">
			{#each chips as s (s)}
				<button
					type="button"
					class={cn(
						'shrink-0 rounded-full border px-3 py-1 text-sm whitespace-nowrap',
						query.status === s
							? 'border-primary bg-primary text-primary-foreground'
							: 'bg-background hover:bg-accent'
					)}
					aria-pressed={query.status === s}
					onclick={() => (query.status = s)}
				>
					{s === 'all' ? 'Everyone' : statusLabels[s]}
					<span class="opacity-70">{counts[s]}</span>
				</button>
			{/each}
		</div>

		{#if tags.length}
			<div class="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Tags">
				{#each [{ tag: '', count: data.recipients.length }, ...tags, ...(untagged ? [{ tag: NO_TAG, count: untagged }] : [])] as t (t.tag)}
					{@const on = t.tag === '' ? query.tag === '' : sameTag(query.tag, t.tag)}
					<button
						type="button"
						class={cn(
							'flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-sm whitespace-nowrap',
							on
								? 'border-primary bg-primary text-primary-foreground'
								: 'bg-background hover:bg-accent'
						)}
						aria-pressed={on}
						onclick={() => (query.tag = on && t.tag !== '' ? '' : t.tag)}
					>
						{#if t.tag !== '' && t.tag !== NO_TAG}<TagIcon class="size-3 opacity-60" />{/if}
						{t.tag === '' ? 'All tags' : t.tag === NO_TAG ? 'No tag' : t.tag}
						<span class="opacity-70">{t.count}</span>
					</button>
				{/each}
			</div>
		{/if}

		<div class="flex flex-wrap items-center gap-2 text-sm">
			<NativeSelect bind:value={query.round} aria-label="Print round">
				<NativeSelectOption value="any">Any round</NativeSelectOption>
				<NativeSelectOption value="none">No round</NativeSelectOption>
				{#each rounds as n (n)}
					<NativeSelectOption value={String(n)}>Round {n}</NativeSelectOption>
				{/each}
			</NativeSelect>
			<NativeSelect bind:value={query.sort} aria-label="Sort by">
				{#each Object.entries(sortOptions) as [key, label] (key)}
					<NativeSelectOption value={key}>Sort: {label}</NativeSelectOption>
				{/each}
			</NativeSelect>
			<label class="flex items-center gap-1.5">
				<Checkbox bind:checked={query.noAddress} />
				No address
			</label>
			<div class="ml-auto flex items-center gap-1">
				{#if isFiltered}
					<Button variant="ghost" size="sm" onclick={clearFilters}>Clear</Button>
				{/if}
				<Button
					variant={selecting ? 'secondary' : 'ghost'}
					size="sm"
					onclick={() => {
						tagging = null;
						if (selecting) stopSelecting();
						else selecting = true;
					}}
				>
					{selecting ? 'Done' : 'Select'}
				</Button>
			</div>
		</div>

		<div class="flex items-center gap-2 text-sm text-muted-foreground">
			{#if selecting}
				<Checkbox
					checked={visible.length > 0 && visible.every((r) => selected.includes(r.id))}
					indeterminate={selected.length > 0 && !visible.every((r) => selected.includes(r.id))}
					onCheckedChange={selectAllVisible}
					aria-label="Select all shown"
				/>
			{/if}
			<span>
				{visible.length === data.recipients.length
					? `${visible.length} people`
					: `${visible.length} of ${data.recipients.length} people`}
			</span>
		</div>

		{#if visible.length === 0}
			<p class="rounded-lg border p-6 text-center text-sm text-muted-foreground">
				Nobody matches. <button class="underline" onclick={clearFilters}>Clear filters</button>
			</p>
		{:else}
			<ul class="divide-y rounded-lg border">
				{#each visible as r (r.id)}
					{@const address = formatAddress(r)}
					{@const personTags = tagsOf(r)}
					<li class={cn('px-3 py-2.5', selected.includes(r.id) && 'bg-accent')}>
						<div class="flex items-center gap-3">
							{#if selecting}
								<Checkbox
									checked={selected.includes(r.id)}
									onCheckedChange={() => toggle(r.id)}
									aria-label="Select {r.envelopeName}"
								/>
							{/if}
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							<a
								href={selecting ? undefined : resolve('/recipients/[id]', { id: r.id })}
								class="min-w-0 flex-1"
								role={selecting ? 'button' : undefined}
								tabindex={selecting ? 0 : undefined}
								onclick={(e) => {
									if (selecting) {
										e.preventDefault();
										toggle(r.id);
									}
								}}
								onkeydown={(e) => {
									if (selecting && (e.key === 'Enter' || e.key === ' ')) {
										e.preventDefault();
										toggle(r.id);
									}
								}}
							>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
								<p class="font-medium break-words">
									{r.envelopeName}
									{#if realName(r)}
										<span class="font-normal whitespace-nowrap text-muted-foreground">
											({realName(r)})
										</span>
									{/if}
								</p>
								<p
									class={cn(
										'truncate text-sm',
										hasAddress(r) ? 'text-muted-foreground' : 'text-amber-700'
									)}
								>
									{address.join(', ') || 'No address'}
								</p>
							</a>
							<div class="flex shrink-0 flex-col items-end gap-1">
								<form method="POST" action="?/cards" use:enhance={enhanceCards}>
									<input type="hidden" name="id" value={r.id} />
									<input type="hidden" name="action" value="status" />
									<select
										name="value"
										value={r.status}
										onchange={submitOnChange}
										aria-label="Status for {r.envelopeName}"
										class={cn(
											'h-7 appearance-none rounded-full border px-2.5 text-center text-xs font-medium',
											statusTone[r.status]
										)}
									>
										{#each statusOrder as s (s)}
											<option value={s}>{statusLabels[s]}</option>
										{/each}
									</select>
								</form>
								{#if r.printRound}
									<span class="text-xs text-muted-foreground">Round {r.printRound}</span>
								{/if}
							</div>
						</div>
						{#if !selecting || personTags.length}
							<div class="mt-1.5 flex flex-wrap items-center gap-1">
								{#each personTags as t (t)}
									<button
										type="button"
										class="rounded-full border bg-background px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent"
										disabled={selecting}
										onclick={() => openTags(r.id)}
									>
										{t}
									</button>
								{/each}
								{#if !selecting}
									<button
										type="button"
										class={cn(
											'flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent',
											tagging === r.id && 'border-solid border-primary text-foreground'
										)}
										aria-expanded={tagging === r.id}
										aria-label="Edit tags for {r.envelopeName}"
										onclick={() => openTags(r.id)}
									>
										<TagIcon class="size-3" />
										{tagging === r.id ? 'Done' : personTags.length ? 'Edit' : 'Add tag'}
									</button>
								{/if}
							</div>
							{#if tagging === r.id && !selecting}
								<div class="mt-2 space-y-2 rounded-md border bg-muted/40 p-2">
									{#if tags.length || personTags.length}
										<div
											class="flex flex-wrap gap-1.5"
											role="group"
											aria-label="Tags for {r.envelopeName}"
										>
											{#each mergeTags( tags.map((t) => t.tag), personTags ) as t (t)}
												{@const has = personTags.some((p) => sameTag(p, t))}
												<button
													type="button"
													class={cn(
														'rounded-full border px-3 py-1 text-sm',
														has
															? 'border-primary bg-primary text-primary-foreground'
															: 'bg-background hover:bg-accent'
													)}
													aria-pressed={has}
													onclick={() => setPersonTag(r, t, !has)}
												>
													{t}
												</button>
											{/each}
										</div>
									{/if}
									<div class="flex gap-2">
										<Input
											bind:value={rowNewTag}
											placeholder="New tag"
											aria-label="New tag for {r.envelopeName}"
											autocomplete="off"
											class="h-8 max-w-48 bg-background"
											onkeydown={(e: KeyboardEvent) => {
												if (e.key === 'Enter') {
													e.preventDefault();
													addRowTag(r);
												} else if (e.key === 'Escape') tagging = null;
											}}
										/>
										<Button
											size="sm"
											variant="outline"
											class="h-8"
											disabled={!rowNewTag.trim()}
											onclick={() => addRowTag(r)}
										>
											Add
										</Button>
									</div>
									{#if tagError}<p class="text-sm text-destructive">{tagError}</p>{/if}
								</div>
							{/if}
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{#if selected.length}
		<div
			class="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-lg backdrop-blur"
		>
			<div class="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-3">
				<span class="text-sm font-medium">{selected.length} selected</span>
				<Button
					variant="ghost"
					size="icon"
					onclick={() => (selected = [])}
					aria-label="Clear selection"
				>
					<XIcon />
				</Button>
				<div class="ml-auto flex flex-wrap gap-2">
					<form
						method="POST"
						action="?/tags"
						use:enhance={enhanceCards}
						bind:this={tagForm}
						class="flex gap-2"
					>
						{#each selected as id (id)}<input type="hidden" name="id" value={id} />{/each}
						<input type="hidden" name="action" value={tagAction} />
						<input type="hidden" name="value" value={tagValue} />
						{#if addingTag}
							<Input
								bind:value={newTag}
								placeholder="New tag"
								aria-label="New tag"
								class="h-9 w-32"
								autofocus
								onkeydown={(e: KeyboardEvent) => {
									if (e.key === 'Enter') {
										e.preventDefault();
										addNewTag();
									} else if (e.key === 'Escape') addingTag = false;
								}}
							/>
							<Button size="sm" class="h-9" onclick={addNewTag} disabled={busy || !newTag.trim()}>
								Add
							</Button>
							<Button
								variant="ghost"
								size="icon"
								class="size-9"
								onclick={() => (addingTag = false)}
								aria-label="Cancel new tag"
							>
								<XIcon />
							</Button>
						{:else}
							<NativeSelect
								value=""
								onchange={onTagMenu}
								disabled={busy}
								aria-label="Tags"
								class="h-9"
							>
								<NativeSelectOption value="" disabled>Tag…</NativeSelectOption>
								<optgroup label="Add tag">
									{#each tags as t (t.tag)}
										<NativeSelectOption value="add:{t.tag}">{t.tag}</NativeSelectOption>
									{/each}
									<NativeSelectOption value="new">New tag…</NativeSelectOption>
								</optgroup>
								{#if selectedTags.length}
									<optgroup label="Remove tag">
										{#each selectedTags as t (t.tag)}
											<NativeSelectOption value="remove:{t.tag}">
												Remove {t.tag} ({t.count})
											</NativeSelectOption>
										{/each}
									</optgroup>
								{/if}
							</NativeSelect>
						{/if}
					</form>
					<form method="POST" action="?/cards" use:enhance={enhanceCards}>
						{#each selected as id (id)}<input type="hidden" name="id" value={id} />{/each}
						<input type="hidden" name="action" value="round" />
						<NativeSelect
							name="value"
							value=""
							onchange={submitOnChange}
							disabled={busy}
							aria-label="Add to print round"
							class="h-9"
						>
							<NativeSelectOption value="" disabled>Add to round…</NativeSelectOption>
							{#each rounds as n (n)}
								<NativeSelectOption value={String(n)}>Round {n}</NativeSelectOption>
							{/each}
							<NativeSelectOption value={String(nextRound)}>
								New round {nextRound}
							</NativeSelectOption>
						</NativeSelect>
					</form>
					<form method="POST" action="?/cards" use:enhance={enhanceCards}>
						{#each selected as id (id)}<input type="hidden" name="id" value={id} />{/each}
						<input type="hidden" name="action" value="status" />
						<NativeSelect
							name="value"
							value=""
							onchange={submitOnChange}
							disabled={busy}
							aria-label="Mark as"
							class="h-9"
						>
							<NativeSelectOption value="" disabled>Mark as…</NativeSelectOption>
							{#each statusOrder as s (s)}
								<NativeSelectOption value={s}>{statusLabels[s]}</NativeSelectOption>
							{/each}
						</NativeSelect>
					</form>
				</div>
			</div>
		</div>
	{/if}
{/if}
