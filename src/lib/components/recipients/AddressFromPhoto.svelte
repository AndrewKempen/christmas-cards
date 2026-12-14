<script lang="ts">
	import CameraIcon from '@lucide/svelte/icons/camera';
	import ImageIcon from '@lucide/svelte/icons/image';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import {
		diffAddress,
		type AddressValues,
		type DiffRow,
		type FoundAddress
	} from '#lib/address-photo.js';

	let {
		getCurrent,
		onapply,
		name = '',
		applyLabel = 'Apply changes'
	}: {
		/** The address as it is now (saved, or what's typed in the form). */
		getCurrent: () => AddressValues;
		/** Called with only the fields the person ticked. */
		onapply: (changes: Partial<AddressValues>) => void | Promise<void>;
		/** Recipient's name, to help pick the right address when an envelope has two. */
		name?: string;
		applyLabel?: string;
	} = $props();

	/** Opens the back camera on phones (capture is ignored on desktop, where it's a file picker). */
	let camera: HTMLInputElement | undefined = $state();
	/** Picks a photo already in the library. */
	let library: HTMLInputElement | undefined = $state();
	let status: 'idle' | 'reading' | 'review' | 'applying' = $state('idle');
	let message = $state('');
	let found: FoundAddress[] = $state([]);
	let pick = $state(0);
	let rows: DiffRow[] = $state([]);
	let ticked: Record<string, boolean> = $state({});

	const changedRows = $derived(rows.filter((r) => r.changed));
	const tickedCount = $derived(changedRows.filter((r) => ticked[r.field]).length);

	const review = (i: number) => {
		pick = i;
		rows = diffAddress(getCurrent(), found[i]);
		ticked = Object.fromEntries(rows.map((r) => [r.field, r.suggested]));
	};

	/** Phone photos are often 5-10 MB. Shrink to what the model reads anyway (about 1568 px). */
	const shrink = async (file: File): Promise<Blob> => {
		try {
			const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
			const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
			const canvas = document.createElement('canvas');
			canvas.width = Math.round(bitmap.width * scale);
			canvas.height = Math.round(bitmap.height * scale);
			canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			bitmap.close();
			const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
			if (blob) return blob;
		} catch {
			// Browser can't decode it (e.g. HEIC outside Safari): send it as is and let the server say.
		}
		return file;
	};

	const read = async (file: File) => {
		status = 'reading';
		message = '';
		try {
			const body = new FormData();
			const image = await shrink(file);
			body.set('photo', image, 'photo.jpg');
			if (name) body.set('name', name);
			const res = await fetch('/api/address-from-photo', { method: 'POST', body });
			const data = (await res.json().catch(() => null)) as {
				addresses?: FoundAddress[];
				problem?: string;
				message?: string;
			} | null;
			if (!res.ok) throw new Error(data?.message ?? `Something went wrong (${res.status}).`);
			found = data?.addresses ?? [];
			if (!found.length) throw new Error(data?.problem || 'No address found in that photo.');
			review(0);
			status = 'review';
		} catch (e) {
			message = e instanceof Error ? e.message : String(e);
			status = 'idle';
		}
	};

	const apply = async () => {
		const changes: Partial<AddressValues> = {};
		for (const r of changedRows) if (ticked[r.field]) changes[r.field] = r.proposed;
		status = 'applying';
		try {
			await onapply(changes);
			status = 'idle';
			message = `Updated ${tickedCount} field${tickedCount === 1 ? '' : 's'}.`;
			rows = [];
		} catch (e) {
			message = e instanceof Error ? e.message : String(e);
			status = 'review';
		}
	};

	const onpick = (e: Event & { currentTarget: HTMLInputElement }) => {
		const file = e.currentTarget.files?.[0];
		e.currentTarget.value = '';
		if (file) void read(file);
	};

	const cancel = () => {
		status = 'idle';
		rows = [];
		message = '';
	};
</script>

<div class="space-y-3">
	<input
		bind:this={camera}
		type="file"
		accept="image/*"
		capture="environment"
		class="hidden"
		onchange={onpick}
	/>
	<input bind:this={library} type="file" accept="image/*" class="hidden" onchange={onpick} />

	{#if status !== 'review' && status !== 'applying'}
		<div class="flex flex-wrap gap-2">
			<Button
				type="button"
				variant="outline"
				class="flex-1 sm:flex-none"
				disabled={status === 'reading'}
				onclick={() => camera?.click()}
			>
				{#if status === 'reading'}
					<LoaderIcon class="animate-spin" /> Reading address…
				{:else}
					<CameraIcon /> Address from a photo
				{/if}
			</Button>
			{#if status !== 'reading'}
				<Button type="button" variant="ghost" onclick={() => library?.click()}>
					<ImageIcon /> Choose existing
				</Button>
			{/if}
		</div>
		{#if message}
			<p class="text-sm text-muted-foreground" role="status">{message}</p>
		{/if}
	{:else}
		<section class="space-y-3 rounded-lg border p-4" aria-label="Review address from photo">
			<div class="space-y-1">
				<h2 class="text-sm font-medium">Review the address from your photo</h2>
				{#if changedRows.length}
					<p class="text-xs text-muted-foreground">
						Tick the changes to keep. Nothing is changed until you apply.
					</p>
				{:else}
					<p class="text-sm text-muted-foreground">This address matches what you already have.</p>
				{/if}
			</div>

			{#if found.length > 1}
				<div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Which address">
					{#each found as a, i (i)}
						<Button
							type="button"
							size="sm"
							variant={i === pick ? 'default' : 'outline'}
							role="radio"
							aria-checked={i === pick}
							onclick={() => review(i)}
						>
							{a.label}
						</Button>
					{/each}
				</div>
			{/if}

			<ul class="divide-y rounded-md border">
				{#each rows as r (r.field)}
					<li class="flex items-start gap-3 p-3 {r.changed ? '' : 'opacity-60'}">
						{#if r.changed}
							<Checkbox
								id="apply-{r.field}"
								class="mt-0.5"
								checked={ticked[r.field]}
								onCheckedChange={(v) => (ticked[r.field] = v === true)}
								aria-label="Apply {r.label}"
							/>
						{:else}
							<span class="size-4 shrink-0"></span>
						{/if}
						<label for="apply-{r.field}" class="min-w-0 flex-1 space-y-0.5 text-sm">
							<span class="block text-xs text-muted-foreground">
								{r.label}
								{#if !r.changed}· no change{/if}
								{#if r.unsure && r.changed}
									<span class="font-medium text-amber-700 dark:text-amber-400">
										· hard to read, check it
									</span>
								{/if}
							</span>
							{#if r.changed}
								{#if r.current}
									<span class="block break-words text-muted-foreground line-through">
										{r.current}
									</span>
								{/if}
								<span class="block font-medium break-words">
									{r.proposed || '(blank)'}
								</span>
							{:else}
								<span class="block break-words">{r.current || '—'}</span>
							{/if}
						</label>
					</li>
				{/each}
			</ul>

			{#if message}
				<p class="text-sm text-destructive" role="alert">{message}</p>
			{/if}

			<div class="flex flex-wrap gap-2">
				{#if changedRows.length}
					<Button
						type="button"
						class="flex-1 sm:flex-none"
						disabled={!tickedCount || status === 'applying'}
						onclick={apply}
					>
						{status === 'applying' ? 'Saving…' : `${applyLabel} (${tickedCount})`}
					</Button>
				{/if}
				<Button type="button" variant="outline" onclick={() => camera?.click()}>
					<CameraIcon /> Another photo
				</Button>
				<Button type="button" variant="ghost" onclick={() => library?.click()}>
					<ImageIcon /> Choose existing
				</Button>
				<Button type="button" variant="ghost" onclick={cancel}>
					{changedRows.length ? 'Cancel' : 'Close'}
				</Button>
			</div>
		</section>
	{/if}
</div>
