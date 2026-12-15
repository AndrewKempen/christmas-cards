<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { NAME_GAP, RETURN_MARGIN, canMail, envelopeLines } from '#lib/envelope.js';
	import { envelopeDimensions, fonts, formatInches, pageDimensions } from '#lib/settings.js';
	import { statusLabels } from '#lib/season.js';
	import { cn } from '#lib/utils.js';
	import { logPrinted, openEnvelopePdf } from '#lib/print-envelopes.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const rounds = $derived.by(() => {
		const list: { round: number; toMail: number; mailed: number }[] = [];
		for (const p of data.people) {
			let r = list.find((x) => x.round === p.printRound);
			if (!r) list.push((r = { round: p.printRound, toMail: 0, mailed: 0 }));
			if (p.status === 'mailed') r.mailed++;
			else r.toMail++;
		}
		return list.sort((a, b) => a.round - b.round);
	});

	// Start on the first round that still has envelopes to print.
	let round = $state(
		untrack(() => rounds.find((r) => r.toMail > 0)?.round ?? rounds.at(-1)?.round ?? 0)
	);
	let includeMailed = $state(false);
	let pdfUrl = $state('');
	let pdfLabel = $state('');
	let building = $state(false);
	let marking = $state(false);

	const inRound = $derived(data.people.filter((p) => p.printRound === round));
	const toPrint = $derived(
		inRound.filter((p) => canMail(p) && (includeMailed || p.status !== 'mailed'))
	);
	const missingAddress = $derived(inRound.filter((p) => !canMail(p)));
	const toMark = $derived(toPrint.filter((p) => p.status !== 'mailed'));
	const size = $derived(envelopeDimensions(data.settings));
	const paper = $derived(pageDimensions(data.settings));
	const sample = $derived(toPrint[0] ?? inRound[0]);

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

	// People picked for a one-off print or reprint. Only those in the round on screen count.
	const selected = new SvelteSet<string>();
	const picked = $derived(inRound.filter((p) => selected.has(p.id) && canMail(p)));
	const wasPrinted = (p: (typeof inRound)[number]) => p.printed || p.status === 'mailed';

	/**
	 * Makes the PDF and opens it. `log` notes the print in each person's history;
	 * `single` marks a one-off (a few people) rather than the whole round.
	 */
	const makePdf = async (
		people: typeof toPrint,
		label: string,
		log: false | { single: boolean } = false
	) => {
		building = true;
		try {
			pdfUrl = await openEnvelopePdf(people, data.settings);
			pdfLabel = label;
		} finally {
			building = false;
		}
		if (
			log &&
			(await logPrinted(
				people.map((p) => p.id),
				log
			))
		)
			await invalidateAll();
	};

	const printSome = async (people: typeof toPrint) => {
		const label =
			people.length === 1
				? `envelope for ${people[0].envelopeName}`
				: plural(people.length, 'envelope');
		await makePdf(people, label, { single: true });
		selected.clear();
	};
</script>

<div class="space-y-4">
	<div class="flex items-baseline justify-between gap-2">
		<h1 class="text-xl font-semibold">Print envelopes</h1>
		<a href={resolve('/settings')} class="text-sm underline">Envelope settings</a>
	</div>

	{#if rounds.length === 0}
		<Card.Root>
			<Card.Header>
				<Card.Title>Nobody is in a print round yet</Card.Title>
				<Card.Description>
					On the list, tap Select, choose the people you couldn't hand a card to, then use "Add to
					round…".
				</Card.Description>
			</Card.Header>
			<Card.Footer><Button href={resolve('/')}>Go to the list</Button></Card.Footer>
		</Card.Root>
	{:else}
		{#if !data.settings.returnAddress}
			<Alert.Root>
				<Alert.Title>No return address yet</Alert.Title>
				<Alert.Description>
					Add it in <a class="underline" href={resolve('/settings')}>envelope settings</a> so it prints
					in the corner.
				</Alert.Description>
			</Alert.Root>
		{/if}

		<div class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Print round">
			{#each rounds as r (r.round)}
				<button
					type="button"
					class={cn(
						'shrink-0 rounded-lg border px-3 py-2 text-left text-sm',
						round === r.round
							? 'border-primary bg-primary text-primary-foreground'
							: 'hover:bg-accent'
					)}
					aria-pressed={round === r.round}
					onclick={() => (round = r.round)}
				>
					<span class="block font-medium">Round {r.round}</span>
					<span class="opacity-80">
						{r.toMail ? `${r.toMail} to print` : 'All printed'}{r.mailed
							? `, ${r.mailed} mailed`
							: ''}
					</span>
				</button>
			{/each}
		</div>

		{#if sample}
			<!-- Rough preview of the layout. The PDF is what actually prints. -->
			<div class="mx-auto w-full max-w-md" style="container-type: inline-size">
				{#if paper.flap}
					<!-- The open flap, above the envelope's top edge. Nothing prints here. -->
					<div class="relative w-full" style="aspect-ratio: {size.width} / {paper.flap}">
						<svg
							class="absolute inset-0 size-full text-gray-300"
							viewBox="0 0 100 100"
							preserveAspectRatio="none"
							aria-hidden="true"
						>
							<polygon
								points="0,100 12,2 88,2 100,100"
								fill="white"
								stroke="currentColor"
								stroke-dasharray="4 3"
								vector-effect="non-scaling-stroke"
							/>
						</svg>
						<span
							class="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground"
						>
							Flap open ({formatInches(paper.flap)} in)
						</span>
					</div>
				{/if}
				<div
					class="relative w-full rounded-sm border bg-white text-black shadow-sm"
					style="aspect-ratio: {size.width} / {size.height}; --pt: calc(100cqw / {size.width * 72})"
					aria-label="Envelope preview"
				>
					<div
						class="absolute leading-[1.25] whitespace-pre-line [text-box:trim-start_cap_alphabetic]"
						style="left: {(RETURN_MARGIN / size.width) * 100}%; top: {(RETURN_MARGIN /
							size.height) *
							100}%; font-family: {fonts[data.settings.returnFont]
							.css}; font-size: calc(var(--pt) * {data.settings.returnSize})"
					>
						{data.settings.returnAddress || 'Return address'}
					</div>
					<div class="absolute top-1/2 left-1/2 -translate-1/2 leading-[1.25] whitespace-nowrap">
						{#each envelopeLines(sample) as line, i (i)}
							<div
								style="font-family: {fonts[
									i === 0 ? data.settings.nameFont : data.settings.addressFont
								].css}; font-size: calc(var(--pt) * {i === 0
									? data.settings.nameSize
									: data.settings.addressSize}){i === 0
									? `; margin-bottom: calc(var(--pt) * ${data.settings.addressSize * NAME_GAP})`
									: ''}"
							>
								{line}
							</div>
						{/each}
					</div>
					<div
						class="absolute top-[7%] right-[5%] h-[22%] w-[13%] border border-dashed border-gray-300"
					></div>
				</div>
			</div>
		{/if}

		<Card.Root>
			<Card.Content class="space-y-3">
				<div class="flex flex-wrap gap-2">
					<Button
						variant="outline"
						disabled={building || toPrint.length === 0}
						onclick={() => makePdf(toPrint.slice(0, 1), 'test envelope')}
					>
						Test envelope
					</Button>
					<Button
						disabled={building || toPrint.length === 0}
						onclick={() =>
							makePdf(toPrint, `${plural(toPrint.length, 'envelope')} for round ${round}`, {
								single: false
							})}
					>
						<PrinterIcon />
						{building ? 'Making PDF…' : `Print ${plural(toPrint.length, 'envelope')}`}
					</Button>
				</div>
				{#if pdfUrl}
					<p class="text-sm">
						Ready:
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- local blob: URL -->
						<a class="underline" href={pdfUrl} target="_blank" rel="noopener">open the PDF</a>
						({pdfLabel}) if it didn't open by itself.
					</p>
				{/if}
				<label class="flex items-center gap-2 text-sm">
					<Checkbox bind:checked={includeMailed} />
					Include people already marked mailed
				</label>
				<p class="text-sm text-muted-foreground">
					To reprint one that jammed or smeared, tap the printer next to their name below, or tick a
					few and print just those. Their round and status stay as they are.
				</p>
				<details class="text-sm text-muted-foreground">
					<summary class="cursor-pointer">Printing tips for the ET-8550</summary>
					<ul class="mt-2 list-disc space-y-1 pl-5">
						<li>
							In the print dialog choose a paper size of {formatInches(paper.width)} × {formatInches(
								paper.height
							)} in{paper.flap ? ' (the envelope with its flap open)' : ''} and print at
							<strong>Actual size / 100%</strong>, not "Fit to page".
						</li>
						{#if paper.flap}
							<li>
								Flap-open mode: unfold the flap and load each envelope so the
								<strong>open flap goes into the printer first</strong>, printable side as usual.
								Check with the test envelope first.
							</li>
						{/if}
						<li>
							Print the test envelope on a sheet of plain paper first and hold it against an
							envelope to check the position and which way to feed it.
						</li>
						<li>
							Smearing or scuffs: turn on <strong>Thick Paper</strong> on the printer (Settings → General
							Settings → Printer Settings), or tick "Thick Paper and Envelopes" in the driver's extended
							settings. It prints slower but lifts the head off the envelope. Turn it off again for photos.
						</li>
						<li>
							Set the paper type to <strong>Envelope</strong> and quality to Standard, not High, so less
							ink goes down. Flatten envelopes first and take each one off the tray as it comes out instead
							of letting them stack.
						</li>
						<li>
							If it's a little off, adjust the line-up in
							<a class="underline" href={resolve('/settings')}>envelope settings</a>.
						</li>
					</ul>
				</details>
			</Card.Content>
		</Card.Root>

		{#if toMark.length}
			<form
				method="POST"
				action="?/markMailed"
				class="flex flex-wrap items-center gap-3 rounded-lg border p-3"
				use:enhance={() => {
					marking = true;
					return async ({ update }) => {
						await update({ reset: false });
						marking = false;
					};
				}}
			>
				{#each toMark as p (p.id)}<input type="hidden" name="id" value={p.id} />{/each}
				<p class="flex-1 text-sm">
					Once they've printed, mark {toMark.length === 1 ? 'this one' : `these ${toMark.length}`} as
					mailed.
				</p>
				<Button type="submit" variant="secondary" disabled={marking}>
					{marking ? 'Saving…' : 'Mark as mailed'}
				</Button>
			</form>
		{:else if form?.marked}
			<p class="text-sm text-muted-foreground">Marked {form.marked} as mailed.</p>
		{/if}

		{#if missingAddress.length}
			<Alert.Root>
				<Alert.Title>Skipped: no full address</Alert.Title>
				<Alert.Description>
					{#each missingAddress as p, i (p.id)}{i ? ', ' : ''}<a
							class="underline"
							href={resolve('/recipients/[id]', { id: p.id })}
						>
							{p.envelopeName}
						</a>{/each}
				</Alert.Description>
			</Alert.Root>
		{/if}

		{#if picked.length}
			<div
				class="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-3 shadow-md"
			>
				<p class="flex-1 text-sm">{plural(picked.length, 'envelope')} picked</p>
				<Button variant="ghost" size="sm" onclick={() => selected.clear()}>Clear</Button>
				<Button size="sm" disabled={building} onclick={() => printSome(picked)}>
					<PrinterIcon />
					Print {picked.length === 1 ? 'it' : `these ${picked.length}`}
				</Button>
			</div>
		{/if}

		<ul class="divide-y rounded-lg border">
			{#each inRound as p (p.id)}
				<li class="flex items-center gap-3 px-3 py-2 text-sm">
					{#if canMail(p)}
						<Checkbox
							checked={selected.has(p.id)}
							onCheckedChange={(on) => (on ? selected.add(p.id) : selected.delete(p.id))}
							aria-label="Pick {p.envelopeName} to print"
						/>
					{:else}
						<span class="size-4 shrink-0"></span>
					{/if}
					<a href={resolve('/recipients/[id]', { id: p.id })} class="min-w-0 flex-1">
						<p class="truncate font-medium">{p.envelopeName}</p>
						<p class="truncate text-muted-foreground">{envelopeLines(p).slice(1).join(', ')}</p>
					</a>
					<span class="shrink-0 text-right text-xs text-muted-foreground">
						{statusLabels[p.status]}{#if p.printed && p.status !== 'mailed'}<br />Printed{/if}
					</span>
					{#if canMail(p)}
						<Button
							variant="ghost"
							size="icon"
							class="shrink-0"
							disabled={building}
							onclick={() => printSome([p])}
							aria-label="{wasPrinted(p) ? 'Reprint' : 'Print'} envelope for {p.envelopeName}"
							title={wasPrinted(p) ? 'Reprint this envelope' : 'Print this envelope'}
						>
							<PrinterIcon />
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>
