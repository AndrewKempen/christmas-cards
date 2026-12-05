<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { envelopeSizes, fonts } from '#lib/settings.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let size = $state(untrack(() => data.settings.size));
	let saving = $state(false);
</script>

<h1 class="mb-4 text-xl font-semibold">Envelope settings</h1>

<form
	method="POST"
	class="space-y-4"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update({ reset: false });
			saving = false;
		};
	}}
>
	<Card.Root>
		<Card.Header>
			<Card.Title>Return address</Card.Title>
			<Card.Description>Printed in the top-left corner. One line per row.</Card.Description>
		</Card.Header>
		<Card.Content>
			<Textarea
				name="returnAddress"
				rows={4}
				value={data.settings.returnAddress}
				placeholder="The Smith Family&#10;123 Holly Lane&#10;Portland, OR 97201"
				aria-label="Return address"
			/>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Envelope and lettering</Card.Title>
		</Card.Header>
		<Card.Content class="space-y-4">
			<div class="space-y-1.5">
				<Label for="size">Envelope size</Label>
				<NativeSelect id="size" name="size" bind:value={size}>
					{#each Object.entries(envelopeSizes) as [key, s] (key)}
						<NativeSelectOption value={key}>{s.label}</NativeSelectOption>
					{/each}
				</NativeSelect>
			</div>
			{#if size === 'custom'}
				<div class="grid grid-cols-2 gap-3">
					<div class="space-y-1.5">
						<Label for="customWidth">Width (in)</Label>
						<Input
							id="customWidth"
							name="customWidth"
							type="number"
							step="0.125"
							value={data.settings.customWidth}
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="customHeight">Height (in)</Label>
						<Input
							id="customHeight"
							name="customHeight"
							type="number"
							step="0.125"
							value={data.settings.customHeight}
						/>
					</div>
				</div>
			{:else}
				<input type="hidden" name="customWidth" value={data.settings.customWidth} />
				<input type="hidden" name="customHeight" value={data.settings.customHeight} />
			{/if}
			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<Label for="font">Font</Label>
					<NativeSelect id="font" name="font" value={data.settings.font}>
						{#each Object.entries(fonts) as [key, label] (key)}
							<NativeSelectOption value={key}>{label}</NativeSelectOption>
						{/each}
					</NativeSelect>
				</div>
				<div class="space-y-1.5">
					<Label for="fontSize">Size (pt)</Label>
					<Input
						id="fontSize"
						name="fontSize"
						type="number"
						min="8"
						max="18"
						step="0.5"
						value={data.settings.fontSize}
					/>
				</div>
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Line-up</Card.Title>
			<Card.Description>
				If the test envelope prints a little off, nudge everything here. Positive numbers move it
				right and up.
			</Card.Description>
		</Card.Header>
		<Card.Content class="grid grid-cols-2 gap-3">
			<div class="space-y-1.5">
				<Label for="nudgeX">Right (mm)</Label>
				<Input
					id="nudgeX"
					name="nudgeX"
					type="number"
					min="-20"
					max="20"
					step="0.5"
					value={data.settings.nudgeX}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="nudgeY">Up (mm)</Label>
				<Input
					id="nudgeY"
					name="nudgeY"
					type="number"
					min="-20"
					max="20"
					step="0.5"
					value={data.settings.nudgeY}
				/>
			</div>
		</Card.Content>
	</Card.Root>

	<div class="flex items-center gap-3">
		<Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</Button>
		{#if form?.saved && !saving}<span class="text-sm text-muted-foreground">Saved</span>{/if}
	</div>
</form>
