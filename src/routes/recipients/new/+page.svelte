<script lang="ts">
	import { resolve } from '$app/paths';
	import AddressFromPhoto from '#lib/components/recipients/AddressFromPhoto.svelte';
	import RecipientForm from '#lib/components/recipients/RecipientForm.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import { emptyRecipient } from '#lib/recipients.js';
	import { listSearch } from '#lib/list-return.svelte.js';
	import { ADDRESS_FIELDS, type AddressValues } from '#lib/address-photo.js';
	import { statusLabels } from '#lib/season.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The form's inputs aren't bound to state, so read and fill them directly.
	const field = (f: string) => document.getElementById(f) as HTMLInputElement | null;
	const typedAddress = () =>
		Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, field(f)?.value ?? ''])) as AddressValues;
	const fillForm = (changes: Partial<AddressValues>) => {
		for (const [f, v] of Object.entries(changes)) {
			const el = field(f);
			if (el) el.value = v ?? '';
		}
		field('address1')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	};
</script>

<h1 class="mb-4 text-xl font-semibold">Add someone</h1>
<div class="mb-6">
	<AddressFromPhoto getCurrent={typedAddress} onapply={fillForm} applyLabel="Fill in" />
</div>
<RecipientForm
	values={form?.values ?? emptyRecipient()}
	errors={form?.errors}
	allTags={data.allTags}
	submitLabel="Add"
	cancelHref={resolve('/') + listSearch()}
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
