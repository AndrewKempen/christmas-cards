<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import {
		findExisting,
		possibleDuplicate,
		parseDelimitedText,
		parseSheet,
		type Cell,
		type ParsedImport
	} from '#lib/import/spreadsheet.js';
	import { formatPeople } from '#lib/people.js';
	import { formatAddress } from '#lib/season.js';
	import { importFresh } from '#lib/stale-app.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let parsed = $state<ParsedImport | null>(null);
	let readError = $state('');
	let pasted = $state('');
	// Starts on this year so H and round numbers aren't silently skipped.
	// svelte-ignore state_referenced_locally
	let roundYear = $state(String(data.season));
	let showOnly = $state<'all' | 'issues'>('all');
	let submitting = $state(false);
	let onlyExisting = $state(false);

	const rows = $derived(
		(parsed?.rows ?? []).map((row) => {
			const isUpdate = Boolean(findExisting(data.existing, row.recipient));
			const dup = isUpdate ? undefined : possibleDuplicate(data.existing, row.recipient);
			return {
				...row,
				isUpdate,
				warnings: dup
					? [
							...row.warnings,
							`May already be in the list as “${dup.envelopeName}” (${formatPeople(dup.people)}). Importing adds a second entry.`
						]
					: row.warnings
			};
		})
	);
	const importable = $derived(rows.filter((r) => r.errors.length === 0));
	const visible = $derived(
		showOnly === 'issues' ? rows.filter((r) => r.errors.length || r.warnings.length) : rows
	);
	const hasRounds = $derived(rows.some((r) => r.printRound !== null || r.handDelivered));
	const hasTags = $derived(rows.some((r) => r.tags.length > 0));
	const counts = $derived({
		new: importable.filter((r) => !r.isUpdate).length,
		update: importable.filter((r) => r.isUpdate).length,
		errors: rows.length - importable.length,
		warnings: rows.filter((r) => r.errors.length === 0 && r.warnings.length > 0).length
	});
	const yearOptions = $derived([data.season, data.season - 1, data.season - 2]);

	const load = (sheet: Cell[][]) => {
		readError = '';
		parsed = parseSheet(sheet);
		if (parsed.rows.length === 0) readError = 'No rows found under the header row.';
		else if (!parsed.mapping.envelopeName && !parsed.mapping.firstName)
			readError = "Couldn't find a name column. Is the first row the header?";
	};

	const onFile = async (event: Event) => {
		const file = (event.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		try {
			if (/\.(csv|tsv|txt)$/i.test(file.name)) {
				load(parseDelimitedText(await file.text()));
			} else {
				const { readSheet } = await importFresh(() => import('read-excel-file/browser'));
				load(await readSheet(file));
			}
		} catch (e) {
			parsed = null;
			readError = `Couldn't read that file: ${e instanceof Error ? e.message : String(e)}`;
		}
	};

	const onPaste = () => {
		if (pasted.trim()) load(parseDelimitedText(pasted));
	};
</script>

<div class="space-y-4">
	<div>
		<h1 class="text-xl font-semibold">Import recipients</h1>
		<p class="text-sm text-muted-foreground">
			Choose your Excel file, or copy the rows (including the header) from Excel and paste them
			below. Nothing is saved until you press Import. People already in the app are matched by
			envelope name and street address and updated instead of duplicated.
		</p>
	</div>

	{#if form?.success}
		<Alert.Root>
			<Alert.Title>Import finished</Alert.Title>
			<Alert.Description>
				Added {form.created}, updated {form.updated}{form.skipped
					? `, skipped ${form.skipped} with problems`
					: ''}.
				{#if form.rounds}Recorded {form.rounds} print rounds for {form.roundYear}.{/if}
				{#if form.handed}Marked {form.handed} hand delivered for {form.roundYear}.{/if}
				{#if form.tagged}Added tags to {form.tagged}
					{form.tagged === 1 ? 'person' : 'people'}.{/if}
				{#if form.notFound}{form.notFound}
					{form.notFound === 1 ? "row didn't" : "rows didn't"} match anyone in the list and
					{form.notFound === 1 ? 'was' : 'were'} left out.{/if}
				<a class="underline" href={resolve('/')}>View recipients</a>
			</Alert.Description>
		</Alert.Root>
	{:else if form?.message}
		<Alert.Root variant="destructive">
			<Alert.Title>Import failed</Alert.Title>
			<Alert.Description>{form.message}</Alert.Description>
		</Alert.Root>
	{/if}

	<Card.Root>
		<Card.Content class="grid gap-4 md:grid-cols-2">
			<div class="space-y-2">
				<Label for="file">Excel or CSV file</Label>
				<input
					id="file"
					type="file"
					accept=".xlsx,.csv,.tsv,.txt"
					onchange={onFile}
					class="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm file:font-medium"
				/>
			</div>
			<div class="space-y-2">
				<Label for="paste">Or paste from Excel</Label>
				<textarea
					id="paste"
					bind:value={pasted}
					rows="3"
					class="w-full rounded-md border bg-transparent px-3 py-2 font-mono text-xs"
					placeholder="Print Round	First Name	Last Name	..."></textarea>
				<Button variant="secondary" size="sm" onclick={onPaste} disabled={!pasted.trim()}>
					Preview pasted rows
				</Button>
			</div>
		</Card.Content>
	</Card.Root>

	{#if readError}
		<Alert.Root variant="destructive">
			<Alert.Description>{readError}</Alert.Description>
		</Alert.Root>
	{/if}

	{#if parsed && rows.length}
		<Card.Root>
			<Card.Header>
				<Card.Title>Preview</Card.Title>
				<Card.Description>
					{counts.new} new, {counts.update} updates{counts.warnings
						? `, ${counts.warnings} to double-check`
						: ''}{counts.errors ? `, ${counts.errors} can't be imported` : ''}.
					{#if parsed.unmappedHeaders.length}
						Ignored columns: {parsed.unmappedHeaders.join(', ')}.
					{/if}
					{#if hasTags}
						Tags from the {parsed.mapping.tags} column are added to anyone already in the list.
					{/if}
				</Card.Description>
			</Card.Header>
			<Card.Content class="space-y-4">
				<form
					method="POST"
					class="flex flex-wrap items-end gap-3"
					use:enhance={() => {
						submitting = true;
						return async ({ result, update }) => {
							submitting = false;
							await update({ reset: false });
							if (result.type === 'success') {
								parsed = null;
								pasted = '';
								await invalidateAll();
							}
						};
					}}
				>
					<input
						type="hidden"
						name="rows"
						value={JSON.stringify(
							importable.map(({ recipient, printRound, handDelivered, tags }) => ({
								recipient,
								printRound,
								handDelivered,
								tags
							}))
						)}
					/>
					{#if hasRounds}
						<div class="space-y-1">
							<Label for="roundYear">Print Round column</Label>
							<NativeSelect id="roundYear" name="roundYear" bind:value={roundYear}>
								<NativeSelectOption value="">Don't import rounds or H</NativeSelectOption>
								{#each yearOptions as y (y)}
									<NativeSelectOption value={String(y)}>Cards for {y}</NativeSelectOption>
								{/each}
							</NativeSelect>
						</div>
					{/if}
					{#if counts.update > 0 && counts.new > 0}
						<label class="flex h-9 items-center gap-1.5 text-sm">
							<Checkbox bind:checked={onlyExisting} />
							Only update people already in the list
						</label>
						{#if onlyExisting}<input type="hidden" name="onlyExisting" value="1" />{/if}
					{/if}
					<Button
						type="submit"
						disabled={submitting || (onlyExisting ? counts.update : importable.length) === 0}
					>
						{submitting
							? 'Importing…'
							: onlyExisting
								? `Update ${counts.update} recipients`
								: `Import ${importable.length} recipients`}
					</Button>
					<div class="ml-auto flex gap-1 text-sm">
						<Button
							variant={showOnly === 'all' ? 'secondary' : 'ghost'}
							size="sm"
							onclick={() => (showOnly = 'all')}
						>
							All
						</Button>
						<Button
							variant={showOnly === 'issues' ? 'secondary' : 'ghost'}
							size="sm"
							onclick={() => (showOnly = 'issues')}
						>
							Issues only
						</Button>
					</div>
				</form>

				<ul class="divide-y rounded-lg border">
					{#each visible as row (row.sourceRow)}
						<li class="flex gap-3 p-3 {row.errors.length ? 'bg-destructive/5' : ''}">
							<span class="w-8 shrink-0 pt-0.5 text-xs text-muted-foreground">
								#{row.sourceRow}
							</span>
							<div class="min-w-0 flex-1 space-y-0.5">
								<p class="font-medium">
									{row.recipient.envelopeName || 'No name'}
									{#if row.errors.length === 0}
										<Badge variant="outline" class="ml-1">{row.isUpdate ? 'Update' : 'New'}</Badge>
									{/if}
									{#if row.printRound}
										<Badge variant="secondary" class="ml-1">Round {row.printRound}</Badge>
									{:else if row.handDelivered}
										<Badge variant="secondary" class="ml-1">Hand delivered</Badge>
									{/if}
									{#each row.tags as t (t)}
										<Badge variant="secondary" class="ml-1">{t}</Badge>
									{/each}
								</p>
								<p class="text-sm text-muted-foreground">
									{formatAddress(row.recipient).join(', ') || 'No address'}
								</p>
								{#each row.errors as e (e)}<p class="text-sm text-destructive">{e}</p>{/each}
								{#each row.warnings as w (w)}<p class="text-sm text-amber-700">{w}</p>{/each}
							</div>
						</li>
					{/each}
				</ul>
			</Card.Content>
		</Card.Root>
	{/if}
</div>
