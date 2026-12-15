<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import {
		envelopeDimensions,
		envelopeSizes,
		fonts,
		formatInches,
		parseInches
	} from '#lib/settings.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let size = $state(untrack(() => data.settings.size));
	let chosen = $state(
		untrack(() => ({
			name: data.settings.nameFont,
			address: data.settings.addressFont,
			return: data.settings.returnFont
		}))
	);
	let saving = $state(false);
	let flapOpen = $state(untrack(() => data.settings.flapOpen));
	let flapText = $state(untrack(() => formatInches(data.settings.flapHeight)));
	// Shown as a check on what was typed; the saved size is what prints.
	const openHeight = $derived.by(() => {
		const flap = Number(parseInches(flapText));
		return Number.isFinite(flap) && flap > 0
			? formatInches(envelopeDimensions(data.settings).height + flap)
			: '';
	});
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
			<div class="space-y-2 rounded-lg border p-3">
				<label class="flex items-center gap-2 text-sm font-medium">
					<Checkbox name="flapOpen" bind:checked={flapOpen} />
					Print with the flap open
				</label>
				<p class="text-xs text-muted-foreground">
					Feed envelopes with the flap unfolded so they go through flat. The page gets taller by the
					flap; the addresses stay in the same place on the envelope.
				</p>
				{#if flapOpen}
					<div class="space-y-1.5">
						<Label for="flapHeight">Flap height (in)</Label>
						<Input
							id="flapHeight"
							name="flapHeight"
							inputmode="decimal"
							bind:value={flapText}
							class="max-w-32"
						/>
						<p class="text-xs text-muted-foreground">
							Fractions are fine, like 2 21/32.{#if openHeight}{' '}
								Envelope with the flap open: {openHeight} in tall.{/if}
						</p>
					</div>
				{:else}
					<input type="hidden" name="flapHeight" value={data.settings.flapHeight} />
				{/if}
			</div>
			{#each [{ key: 'name', label: 'Name line', min: 8, max: 32, sample: 'The Smith Family', size: data.settings.nameSize }, { key: 'address', label: 'Address', min: 8, max: 18, sample: '123 Holly Lane, Portland, OR 97201', size: data.settings.addressSize }, { key: 'return', label: 'Return address', min: 6, max: 18, sample: 'The Kempens, 100 Holly Lane', size: data.settings.returnSize }] as const as part (part.key)}
				<div class="grid grid-cols-[1fr_6rem] gap-3">
					<div class="space-y-1.5">
						<Label for="{part.key}Font">{part.label} font</Label>
						<NativeSelect
							id="{part.key}Font"
							name="{part.key}Font"
							bind:value={chosen[part.key]}
							class="w-full"
						>
							{#each Object.entries(fonts) as [key, f] (key)}
								<NativeSelectOption value={key}>{f.label}</NativeSelectOption>
							{/each}
						</NativeSelect>
					</div>
					<div class="space-y-1.5">
						<Label for="{part.key}Size">Size (pt)</Label>
						<Input
							id="{part.key}Size"
							name="{part.key}Size"
							type="number"
							min={part.min}
							max={part.max}
							step="0.5"
							value={part.size}
						/>
					</div>
				</div>
				<p
					class="-mt-2 truncate text-lg"
					style="font-family: {fonts[chosen[part.key]].css}"
					aria-hidden="true"
				>
					{part.sample}
				</p>
			{/each}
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
