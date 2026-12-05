<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import {
		diffValues,
		FIELD_LABELS,
		itemVersion,
		type FieldDiff,
		type ItemChoice,
		type OtherContact,
		type PlanItem,
		type Side,
		type SyncField,
		type SyncValues
	} from '#lib/google-sync.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Choice = {
		action: string;
		fields: Partial<Record<SyncField, Side>>;
		linkTo?: string;
		search: string;
	};

	const defaults = (items: PlanItem[]) =>
		Object.fromEntries(
			items.map((item): [string, Choice] => [
				item.id,
				{ action: item.kind === 'pair' ? 'apply' : item.actions[0], fields: {}, search: '' }
			])
		);

	const items = $derived(data.sync?.items ?? []);
	// Mutated deeply by the controls below, so it can't be a plain $derived.
	// eslint-disable-next-line svelte/prefer-writable-derived
	let choices = $state<Record<string, Choice>>(untrack(() => defaults(data.sync?.items ?? [])));
	$effect(() => {
		choices = defaults(items);
	});

	const pairs = $derived(items.filter((i) => i.kind === 'pair'));
	const appOnly = $derived(items.filter((i) => i.kind === 'app'));
	const others = $derived(new Map((data.sync?.others ?? []).map((o) => [o.resourceName, o])));

	/** Contacts picked for linking, so the same one can't be picked twice. */
	const takenBy = $derived(
		new Map(
			appOnly.flatMap((a) => {
				const c = choices[a.id];
				return c?.action === 'link' && c.linkTo ? [[c.linkTo, a.id]] : [];
			})
		)
	);

	const searchOthers = (id: string, query: string): OtherContact[] => {
		const q = query.trim().toLowerCase();
		if (q.length < 2) return [];
		const out: OtherContact[] = [];
		for (const o of others.values()) {
			const owner = takenBy.get(o.resourceName);
			if (owner && owner !== id) continue;
			const hay = `${o.displayName} ${o.values.email} ${o.values.city}`.toLowerCase();
			if (hay.includes(q)) out.push(o);
			if (out.length >= 8) break;
		}
		return out;
	};

	const linkDiffs = (item: PlanItem): FieldDiff[] => {
		const c = choices[item.id];
		const target = c?.linkTo ? others.get(c.linkTo) : undefined;
		return target ? diffValues(item.recipient.values, target.values, null) : [];
	};

	const ready = (item: PlanItem) => {
		const c = choices[item.id];
		if (!c || c.action === 'skip') return false;
		return c.action !== 'link' || !!c.linkTo;
	};
	const count = $derived(items.filter(ready).length);
	const conflicts = $derived(
		pairs.reduce(
			(n, p) => n + (p.kind === 'pair' ? p.diffs.filter((d) => d.conflict).length : 0),
			0
		)
	);

	const setAll = (side: Side | null) => {
		for (const p of pairs) {
			const c = choices[p.id];
			if (!c || p.kind !== 'pair') continue;
			c.fields = side ? Object.fromEntries(p.diffs.map((d) => [d.field, side])) : {};
		}
	};

	const payload = () =>
		JSON.stringify(
			items.filter(ready).map((item): ItemChoice => {
				const c = choices[item.id];
				return {
					id: item.id,
					version: itemVersion(item),
					action: c.action,
					fields: c.fields,
					linkTo: c.action === 'link' ? c.linkTo : undefined
				};
			})
		);

	let applying = $state(false);

	const address = (v: SyncValues) =>
		[v.address1, v.address2, [v.city, v.state].filter(Boolean).join(', '), v.zip]
			.filter(Boolean)
			.join(', ');

	const actionLabels: Record<string, string> = {
		create: 'Add them to Google Contacts',
		link: 'Link to a Google contact…',
		skip: 'Skip for now'
	};

	const when = (d: Date | null | undefined) =>
		d
			? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
			: 'never';
</script>

{#snippet fieldRows(id: string, diffs: FieldDiff[])}
	{@const c = choices[id]}
	<div class="space-y-3">
		{#each diffs as d (d.field)}
			{@const side = c?.fields[d.field] ?? d.suggested}
			<div>
				<div class="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground">
					{FIELD_LABELS[d.field]}
					{#if d.conflict}
						<Badge variant="outline" class="border-amber-500 text-amber-700">
							Different on both
						</Badge>
					{/if}
				</div>
				<div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label={FIELD_LABELS[d.field]}>
					{#each [{ s: 'app', label: 'App', value: d.app }, { s: 'google', label: 'Google', value: d.google }] as const as opt (opt.s)}
						<button
							type="button"
							role="radio"
							aria-checked={side === opt.s}
							disabled={c?.action === 'skip'}
							onclick={() => c && (c.fields[d.field] = opt.s)}
							class={[
								'min-h-11 rounded-md border px-2.5 py-1.5 text-left text-sm break-words transition-colors disabled:opacity-50',
								side === opt.s
									? 'border-primary bg-primary/5 ring-1 ring-primary'
									: 'text-muted-foreground hover:bg-accent'
							]}
						>
							<span class="block text-[11px] tracking-wide uppercase opacity-70">
								Keep {opt.label}
							</span>
							{#if opt.value}{opt.value}{:else}<span class="italic opacity-70">blank</span>{/if}
						</button>
					{/each}
				</div>
			</div>
		{/each}
	</div>
{/snippet}

<div class="space-y-4 pb-24">
	<div>
		<h1 class="text-xl font-semibold">Google Contacts</h1>
		<p class="text-sm text-muted-foreground">
			Match the people on your card list with your Google contacts and bring their details in step,
			either way. Nothing changes until you press Apply.
		</p>
	</div>

	{#if data.connectError}
		<Alert.Root variant="destructive">
			<Alert.Title>Couldn't connect</Alert.Title>
			<Alert.Description>{data.connectError}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if form?.message}
		<Alert.Root variant="destructive">
			<Alert.Description>{form.message}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if form?.applied}
		{@const a = form.applied}
		<Alert.Root>
			<Alert.Title>Sync done</Alert.Title>
			<Alert.Description>
				<p>
					Google: {a.googleUpdated} updated, {a.googleCreated} added. App: {a.appUpdated} updated. {a.linked}
					newly linked.
				</p>
				{#if a.problems.length}
					<ul class="mt-1 list-disc pl-4">
						{#each a.problems as p, i (i)}<li>{p}</li>{/each}
					</ul>
				{/if}
			</Alert.Description>
		</Alert.Root>
	{/if}

	{#if !data.configured}
		<Card.Root>
			<Card.Header>
				<Card.Title>Not set up yet</Card.Title>
				<Card.Description>
					Google sign-in needs a one-time setup in Google Cloud. Follow "Google Contacts sync" in
					the README, using this redirect URI:
				</Card.Description>
			</Card.Header>
			<Card.Content>
				<code class="block rounded bg-muted p-2 text-xs break-all">{data.redirectUri}</code>
			</Card.Content>
		</Card.Root>
	{:else if !data.account}
		<Card.Root>
			<Card.Header>
				<Card.Title>Connect Google</Card.Title>
				<Card.Description>
					Sign in with the Google account that keeps your family's contacts. The app only changes
					contacts it has matched to someone on your list, and never deletes any.
				</Card.Description>
			</Card.Header>
			<Card.Content>
				<Button href="/settings/google/connect" data-sveltekit-reload>
					Connect Google account
				</Button>
			</Card.Content>
		</Card.Root>
	{:else}
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
			<p class="mr-auto">
				Connected to <strong>{data.account.email}</strong>. Last synced {when(
					data.account.lastSyncedAt
				)}.
			</p>
			<Button href="/settings/google/connect" data-sveltekit-reload variant="ghost" size="sm">
				Reconnect
			</Button>
			<form method="POST" action="?/disconnect" use:enhance>
				<Button type="submit" variant="ghost" size="sm">Disconnect</Button>
			</form>
		</div>

		{#if data.syncError}
			<Alert.Root variant="destructive">
				<Alert.Title>Couldn't read Google Contacts</Alert.Title>
				<Alert.Description>{data.syncError.message}</Alert.Description>
			</Alert.Root>
		{:else if data.sync}
			<p class="text-sm text-muted-foreground">
				Checked {data.sync.contactCount} Google contacts. {data.sync.inSync} people are already in step.
				{#if items.length === 0}Nothing to do. 🎉{/if}
			</p>

			{#if pairs.length}
				<section class="space-y-3">
					<div class="flex flex-wrap items-center gap-2">
						<h2 class="mr-auto font-semibold">Matched ({pairs.length})</h2>
						<Button variant="outline" size="sm" onclick={() => setAll('app')}>All from app</Button>
						<Button variant="outline" size="sm" onclick={() => setAll('google')}>
							All from Google
						</Button>
						<Button variant="ghost" size="sm" onclick={() => setAll(null)}>Suggested</Button>
					</div>
					{#if conflicts}
						<p class="text-sm text-muted-foreground">
							Where both sides have a different value, the app's is picked. Tap Google's to keep it
							instead.
						</p>
					{/if}
					{#each pairs as item (item.id)}
						{@const c = choices[item.id]}
						{#if c && item.kind === 'pair'}
							<Card.Root class={c.action === 'skip' ? 'opacity-60' : ''}>
								<Card.Header class="gap-1">
									<div class="flex items-start gap-2">
										<Card.Title class="mr-auto text-base">
											{item.recipient.values.envelopeName}
										</Card.Title>
										{#if !item.linked}<Badge variant="secondary">New match</Badge>{/if}
									</div>
									{#if !item.linked}
										<Card.Description>Google contact: {item.contact.displayName}</Card.Description>
									{/if}
								</Card.Header>
								<Card.Content class="space-y-3">
									{@render fieldRows(item.id, item.diffs)}
									{#if !item.diffs.length}
										<p class="text-sm text-muted-foreground">
											Same details on both sides. Applying just links them.
										</p>
									{/if}
									<label class="flex items-center gap-2 text-sm">
										<input
											type="checkbox"
											checked={c.action === 'skip'}
											onchange={(e) => (c.action = e.currentTarget.checked ? 'skip' : 'apply')}
										/>
										{item.linked ? 'Skip this time' : 'Not the same person, skip'}
									</label>
								</Card.Content>
							</Card.Root>
						{/if}
					{/each}
				</section>
			{/if}

			{#if appOnly.length}
				<section class="space-y-3">
					<h2 class="font-semibold">Not found in Google ({appOnly.length})</h2>
					{#each appOnly as item (item.id)}
						{@const c = choices[item.id]}
						{#if c && item.kind === 'app'}
							{@const target = c.linkTo ? others.get(c.linkTo) : undefined}
							<Card.Root>
								<Card.Header class="gap-1">
									<Card.Title class="text-base">{item.recipient.values.envelopeName}</Card.Title>
									<Card.Description>
										{item.note ?? (address(item.recipient.values) || 'No address')}
									</Card.Description>
								</Card.Header>
								<Card.Content class="space-y-3">
									<NativeSelect bind:value={c.action} class="w-full" aria-label="What to do">
										{#each item.actions as a (a)}
											<NativeSelectOption value={a}>{actionLabels[a]}</NativeSelectOption>
										{/each}
									</NativeSelect>
									{#if c.action === 'link'}
										{#if target}
											<div class="flex items-center gap-2 text-sm">
												<span class="mr-auto">Linked to <strong>{target.displayName}</strong></span>
												<Button
													variant="ghost"
													size="sm"
													onclick={() => {
														c.linkTo = undefined;
														c.fields = {};
													}}
												>
													Change
												</Button>
											</div>
											{@render fieldRows(item.id, linkDiffs(item))}
										{:else}
											<Input
												bind:value={c.search}
												placeholder="Search your contacts by name, email or city"
												aria-label="Search Google contacts"
											/>
											{#each searchOthers(item.id, c.search) as o (o.resourceName)}
												<button
													type="button"
													class="block w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
													onclick={() => (c.linkTo = o.resourceName)}
												>
													<span class="font-medium">{o.displayName}</span>
													<span class="block text-muted-foreground">
														{[o.values.email, address(o.values)].filter(Boolean).join(' · ') ||
															'No email or address'}
													</span>
												</button>
											{/each}
										{/if}
									{/if}
								</Card.Content>
							</Card.Root>
						{/if}
					{/each}
				</section>
			{/if}

			{#if items.length}
				<form
					method="POST"
					action="?/apply"
					class="fixed inset-x-0 bottom-0 z-10 border-t bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
					use:enhance={() => {
						applying = true;
						return async ({ update }) => {
							await update();
							applying = false;
							window.scrollTo({ top: 0 });
						};
					}}
				>
					<input type="hidden" name="choices" value={payload()} />
					<div class="mx-auto flex max-w-5xl items-center gap-3">
						<span class="mr-auto text-sm text-muted-foreground">{count} to apply</span>
						<Button type="submit" disabled={applying || count === 0}>
							{applying ? 'Applying…' : 'Apply'}
						</Button>
					</div>
				</form>
			{/if}
		{/if}
	{/if}
</div>
