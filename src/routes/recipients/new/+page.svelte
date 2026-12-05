<script lang="ts">
	import { resolve } from '$app/paths';
	import RecipientForm from '#lib/components/recipients/RecipientForm.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import { emptyRecipient } from '#lib/recipients.js';
	import { statusLabels } from '#lib/season.js';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<h1 class="mb-4 text-xl font-semibold">Add someone</h1>
<RecipientForm
	values={form?.values ?? emptyRecipient()}
	errors={form?.errors}
	submitLabel="Add"
	cancelHref={resolve('/')}
>
	{#snippet extra()}
		<div class="space-y-1.5">
			<Label for="status">This year</Label>
			<NativeSelect id="status" name="status" value="pending">
				{#each Object.entries(statusLabels) as [value, label] (value)}
					<NativeSelectOption {value}>{label}</NativeSelectOption>
				{/each}
			</NativeSelect>
		</div>
	{/snippet}
</RecipientForm>
