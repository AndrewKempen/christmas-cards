<script lang="ts">
	import { deserialize, enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import MailWarningIcon from '@lucide/svelte/icons/mail-warning';
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import AddressFromPhoto from '#lib/components/recipients/AddressFromPhoto.svelte';
	import History from '#lib/components/recipients/History.svelte';
	import RecipientForm from '#lib/components/recipients/RecipientForm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { statusLabels } from '#lib/season.js';
	import { canMail } from '#lib/envelope.js';
	import { listSearch } from '#lib/list-return.svelte.js';
	import { logPrinted, openEnvelopePdf } from '#lib/print-envelopes.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Back to the list with the filters it had.
	const listHref = $derived(resolve('/') + listSearch());

	const submitOnChange = (event: Event) =>
		(event.currentTarget as HTMLSelectElement).form?.requestSubmit();
	const applyAddress = async (changes: Record<string, string>) => {
		const body = new FormData();
		for (const [k, v] of Object.entries(changes)) body.set(k, v);
		const res = await fetch('?/applyAddress', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await res.text());
		if (result.type !== 'success') throw new Error('Couldn’t save the address. Please try again.');
		await invalidateAll();
	};

	let printing = $state(false);
	let pdfUrl = $state('');
	const reprint = $derived(data.printed || data.status === 'mailed' || data.status === 'returned');
	const printEnvelope = async () => {
		printing = true;
		try {
			pdfUrl = await openEnvelopePdf([data.person], data.settings);
		} finally {
			printing = false;
		}
		if (await logPrinted([data.person.id], { single: true })) await invalidateAll();
	};

	const keepValues =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
</script>

<div class="mb-4 flex items-center gap-2">
	<Button variant="ghost" size="icon" href={listHref} aria-label="Back to list">
		<ArrowLeftIcon />
	</Button>
	<h1 class="truncate text-xl font-semibold">{data.person.envelopeName}</h1>
	{#if data.person.archived}
		<span class="text-sm text-muted-foreground">(archived)</span>
	{/if}
</div>

{#if !data.person.address1 || !data.person.city}
	<p class="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
		No mailing address yet. Add it below, or read it from a photo.
	</p>
{/if}

<section class="mb-6 rounded-lg border p-4">
	<h2 class="mb-3 text-sm font-medium">Christmas {data.season}</h2>
	<div class="flex flex-wrap items-end gap-3">
		<form method="POST" action="?/cards" class="space-y-1.5" use:enhance={keepValues}>
			<input type="hidden" name="action" value="status" />
			<Label for="status">Card</Label>
			<NativeSelect id="status" name="value" value={data.status} onchange={submitOnChange}>
				{#each Object.entries(statusLabels) as [value, label] (value)}
					<NativeSelectOption {value}>{label}</NativeSelectOption>
				{/each}
			</NativeSelect>
		</form>
		<form method="POST" action="?/cards" class="space-y-1.5" use:enhance={keepValues}>
			<input type="hidden" name="action" value="round" />
			<Label for="round">Print round</Label>
			<NativeSelect
				id="round"
				name="value"
				value={data.printRound ? String(data.printRound) : ''}
				onchange={(e: Event) => {
					const select = e.currentTarget as HTMLSelectElement;
					const action = select.form?.querySelector<HTMLInputElement>('input[name=action]');
					if (action) action.value = select.value ? 'round' : 'clearRound';
					select.form?.requestSubmit();
				}}
			>
				<NativeSelectOption value="">None</NativeSelectOption>
				{#each Array.from({ length: Math.max(5, (data.printRound ?? 0) + 1) }, (_, i) => i + 1) as n (n)}
					<NativeSelectOption value={String(n)}>Round {n}</NativeSelectOption>
				{/each}
			</NativeSelect>
		</form>
	</div>
	<p class="mt-2 text-xs text-muted-foreground">
		Putting someone in a print round marks them "To mail". Changes save straight away.
	</p>
	{#if canMail(data.person)}
		<div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
			<Button variant="outline" size="sm" disabled={printing} onclick={printEnvelope}>
				<PrinterIcon />
				{printing ? 'Making PDF…' : reprint ? 'Reprint envelope' : 'Print envelope'}
			</Button>
			{#if pdfUrl}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- local blob: URL -->
				<a class="text-sm underline" href={pdfUrl} target="_blank" rel="noopener">Open the PDF</a>
			{:else}
				<span class="text-xs text-muted-foreground">
					Just this one. Their round stays the same.
				</span>
			{/if}
		</div>
	{/if}
	{#if data.status === 'mailed'}
		<form method="POST" action="?/cards" class="mt-3" use:enhance={keepValues}>
			<input type="hidden" name="action" value="status" />
			<input type="hidden" name="value" value="returned" />
			<Button type="submit" variant="outline" size="sm">
				<MailWarningIcon />
				Mail came back
			</Button>
		</form>
	{:else if data.status === 'returned'}
		<p class="mt-3 text-sm text-destructive">
			This year's card came back. Fix the address below, then put them in a new print round.
		</p>
	{/if}
</section>

<div class="mb-6">
	<AddressFromPhoto
		name={data.person.envelopeName}
		getCurrent={() => data.person}
		onapply={applyAddress}
		applyLabel="Save changes"
	/>
</div>

<RecipientForm
	values={form && 'values' in form && form.values ? form.values : data.person}
	errors={form && 'errors' in form ? form.errors : []}
	allTags={data.allTags}
	submitLabel="Save changes"
	cancelHref={listHref}
/>

<Separator class="my-6" />

<History
	events={data.events}
	cards={{
		...Object.fromEntries(data.history.map((h) => [h.year, h])),
		...(data.status !== 'pending' || data.printRound
			? { [data.season]: { status: data.status, printRound: data.printRound } }
			: {})
	}}
	current={data.person}
/>

<Separator class="my-6" />

<form method="POST" action="?/archive" use:enhance class="space-y-2 pb-6">
	<input type="hidden" name="archived" value={data.person.archived ? '0' : '1'} />
	<p class="text-sm text-muted-foreground">
		{data.person.archived
			? 'This person is hidden from the list.'
			: 'Archiving hides this person from the list but keeps their history.'}
	</p>
	<Button type="submit" variant="outline">
		{data.person.archived ? 'Restore to list' : 'Archive'}
	</Button>
</form>
