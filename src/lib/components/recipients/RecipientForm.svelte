<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { parseAddress, type ParsedAddress } from '#lib/address-parse.js';
	import { formatPeople, MAX_PEOPLE, normalisePeople, type Person } from '#lib/people.js';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import type { RecipientValues } from '#lib/recipients.js';
	import { mergeTags, removeTags, sameTag, splitTags } from '#lib/tags.js';
	import { cn } from '#lib/utils.js';
	import { tick, untrack, type Snippet } from 'svelte';

	let {
		values,
		allTags = [],
		errors = [],
		submitLabel,
		cancelHref,
		extra
	}: {
		values: RecipientValues;
		/** Tags already used on other people, offered as one-tap choices. */
		allTags?: string[];
		errors?: string[];
		submitLabel: string;
		cancelHref: string;
		extra?: Snippet;
	} = $props();

	// Saving the card status or print round reloads the page data, which hands this form a
	// new `values` object. Passing `values.city` straight to an input would then put back the
	// saved text over anything typed. Reading each field through its own $derived means an
	// input only changes when the saved value itself changes (e.g. after "Save changes" on a
	// photo address), so edits in progress survive.
	const envelopeName = $derived(values.envelopeName);
	const address1 = $derived(values.address1);
	const address2 = $derived(values.address2);
	const city = $derived(values.city);
	const region = $derived(values.state);
	const zip = $derived(values.zip);
	const country = $derived(values.country);
	const email = $derived(values.email);
	const phone = $derived(values.phone);
	const notes = $derived(values.notes);

	let saving = $state(false);
	// Always at least one row, so a single person is as quick to type as before.
	let people = $state<Person[]>(
		untrack(() => (values.people?.length ? values.people.map((p) => ({ ...p })) : []))
	);
	if (!people.length) people.push({ first: '', last: '' });
	const envelopeDefault = $derived(formatPeople(normalisePeople(people)));
	const addPerson = async () => {
		// Family members usually share a last name, so start with the one above.
		people.push({ first: '', last: people.at(-1)?.last ?? '' });
		await tick();
		input(`personFirst-${people.length - 1}`)?.focus();
	};
	const removePerson = (i: number) => {
		people.splice(i, 1);
		if (!people.length) people.push({ first: '', last: '' });
	};
	let tags = $state<string[]>(untrack(() => [...(values.tags ?? [])]));
	let newTag = $state('');
	// Known tags first, then any new ones typed on this form.
	const choices = $derived(mergeTags(allTags, tags));

	const hasTag = (tag: string) => tags.some((t) => sameTag(t, tag));
	const toggleTag = (tag: string) =>
		(tags = hasTag(tag) ? removeTags(tags, [tag]) : mergeTags(tags, [tag]));
	// The address inputs aren't bound to state, so read and fill them through the form.
	let formEl = $state<HTMLFormElement>();
	let splitUndo = $state<ParsedAddress | null>(null);
	const input = (name: string) => formEl?.elements.namedItem(name) as HTMLInputElement | null;
	const addressNames = ['address1', 'address2', 'city', 'state', 'zip', 'country'] as const;
	const setAddress = (a: ParsedAddress) => {
		for (const f of addressNames) {
			const el = input(f);
			if (el) el.value = a[f];
		}
	};
	// A single-line input drops the line breaks from a pasted address, which would run
	// "123 Main St" into "Springfield". Keep them apart with commas instead.
	const pasteStreet = (e: ClipboardEvent) => {
		const text = e.clipboardData?.getData('text/plain') ?? '';
		if (!/[\r\n]/.test(text.trim())) return;
		e.preventDefault();
		const el = e.currentTarget as HTMLInputElement;
		const joined = text
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean)
			.join(', ');
		el.setRangeText(joined, el.selectionStart ?? 0, el.selectionEnd ?? 0, 'end');
	};
	// A whole address in the street field gets split into the fields below it.
	const splitStreet = (e: FocusEvent) => {
		const parsed = parseAddress((e.currentTarget as HTMLInputElement).value);
		if (!parsed) return;
		splitUndo = Object.fromEntries(
			addressNames.map((f) => [
				f,
				f === 'address1' ? (e.currentTarget as HTMLInputElement).value : (input(f)?.value ?? '')
			])
		) as ParsedAddress;
		setAddress(parsed);
	};
	const undoSplit = () => {
		if (splitUndo) setAddress(splitUndo);
		splitUndo = null;
	};

	const addTyped = () => {
		const typed = splitTags(newTag);
		if (!typed.length) return;
		// Reuse the existing spelling when someone types "family" and "Family" exists.
		tags = mergeTags(
			tags,
			typed.map((t) => allTags.find((a) => sameTag(a, t)) ?? t)
		);
		newTag = '';
	};
</script>

<form
	bind:this={formEl}
	method="POST"
	action="?/save"
	class="space-y-5"
	use:enhance={() => {
		saving = true;
		return async ({ result, update }) => {
			// Saving goes back to the list. Go to `cancelHref` instead of the server's plain "/",
			// so the list keeps the filters it had.
			if (result.type === 'redirect' && result.location === resolve('/')) {
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- cancelHref is resolved by the caller
				await goto(cancelHref);
			} else {
				await update({ reset: false });
			}
			saving = false;
		};
	}}
>
	{#if errors.length}
		<div
			class="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
		>
			{#each errors as e (e)}<p>{e}</p>{/each}
		</div>
	{/if}

	<fieldset class="space-y-3">
		<div class="space-y-1.5">
			<Label for="envelopeName">Name on envelope</Label>
			<Input
				id="envelopeName"
				name="envelopeName"
				value={envelopeName}
				placeholder="The Smith Family"
				autocomplete="off"
			/>
			<p class="text-xs text-muted-foreground">
				{envelopeDefault
					? `Leave blank to use “${envelopeDefault}”.`
					: 'Leave blank to use the names below.'}
			</p>
		</div>
		<div class="space-y-2" role="group" aria-labelledby="people-label">
			<div class="grid grid-cols-[1fr_1fr_2.25rem] gap-x-2 text-sm font-medium" id="people-label">
				<span>First name</span>
				<span>Last name</span>
				<span class="sr-only">Remove</span>
			</div>
			{#each people as person, i (i)}
				<div class="grid grid-cols-[1fr_1fr_2.25rem] items-center gap-2">
					<Input
						id={`personFirst-${i}`}
						name="personFirst"
						bind:value={person.first}
						aria-label={`First name, person ${i + 1}`}
						autocomplete="off"
					/>
					<Input
						name="personLast"
						bind:value={person.last}
						aria-label={`Last name, person ${i + 1}`}
						autocomplete="off"
					/>
					{#if people.length > 1 || person.first || person.last}
						<Button
							type="button"
							variant="ghost"
							size="icon"
							class="size-9"
							aria-label={`Remove ${[person.first, person.last].filter(Boolean).join(' ') || `person ${i + 1}`}`}
							onclick={() => removePerson(i)}
						>
							<XIcon class="size-4" />
						</Button>
					{/if}
				</div>
			{/each}
			{#if people.length < MAX_PEOPLE}
				<Button type="button" variant="outline" size="sm" onclick={addPerson}>
					<PlusIcon class="size-4" /> Add person
				</Button>
			{/if}
		</div>
	</fieldset>

	<fieldset class="space-y-3">
		<legend class="mb-2 text-sm font-medium">Mailing address</legend>
		<div class="space-y-1.5">
			<Label for="address1">Street address</Label>
			<Input
				id="address1"
				name="address1"
				value={address1}
				autocomplete="off"
				onpaste={pasteStreet}
				onblur={splitStreet}
				oninput={() => (splitUndo = null)}
			/>
			{#if splitUndo}
				<p class="text-xs text-muted-foreground" role="status">
					Split the pasted address into the fields below.
					<button type="button" class="underline underline-offset-2" onclick={undoSplit}>
						Undo
					</button>
				</p>
			{:else}
				<p class="text-xs text-muted-foreground">
					Tip: paste a whole address here and it will be split up for you.
				</p>
			{/if}
		</div>
		<div class="space-y-1.5">
			<Label for="address2">Apartment, unit, etc.</Label>
			<Input id="address2" name="address2" value={address2} autocomplete="off" />
		</div>
		<div class="grid grid-cols-6 gap-3">
			<div class="col-span-6 space-y-1.5 sm:col-span-3">
				<Label for="city">City</Label>
				<Input id="city" name="city" value={city} autocomplete="off" />
			</div>
			<div class="col-span-2 space-y-1.5 sm:col-span-1">
				<Label for="state">State</Label>
				<Input id="state" name="state" value={region} autocomplete="off" />
			</div>
			<div class="col-span-4 space-y-1.5 sm:col-span-2">
				<Label for="zip">Zip code</Label>
				<Input id="zip" name="zip" value={zip} inputmode="numeric" autocomplete="off" />
			</div>
		</div>
		<div class="space-y-1.5">
			<Label for="country">Country</Label>
			<Input
				id="country"
				name="country"
				value={country}
				placeholder="Leave blank for USA"
				autocomplete="off"
			/>
		</div>
	</fieldset>

	<fieldset class="space-y-2">
		<legend class="mb-2 text-sm font-medium">Tags</legend>
		{#each tags as t (t)}<input type="hidden" name="tag" value={t} />{/each}
		{#if choices.length}
			<div class="flex flex-wrap gap-1.5" role="group" aria-label="Tags">
				{#each choices as t (t)}
					<button
						type="button"
						class={cn(
							'rounded-full border px-3 py-1 text-sm',
							hasTag(t)
								? 'border-primary bg-primary text-primary-foreground'
								: 'bg-background hover:bg-accent'
						)}
						aria-pressed={hasTag(t)}
						onclick={() => toggleTag(t)}
					>
						{t}
					</button>
				{/each}
			</div>
		{/if}
		<div class="flex gap-2">
			<Input
				bind:value={newTag}
				name="tag"
				placeholder={choices.length ? 'New tag' : 'Add a tag, e.g. Family'}
				aria-label="New tag"
				autocomplete="off"
				class="max-w-xs"
				onkeydown={(e: KeyboardEvent) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						addTyped();
					}
				}}
			/>
			<Button type="button" variant="outline" onclick={addTyped} disabled={!newTag.trim()}>
				Add tag
			</Button>
		</div>
	</fieldset>

	<fieldset class="space-y-3">
		<legend class="mb-2 text-sm font-medium">Contact</legend>
		<div class="grid gap-3 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="email">Email</Label>
				<Input id="email" name="email" type="email" value={email} autocomplete="off" />
			</div>
			<div class="space-y-1.5">
				<Label for="phone">Phone</Label>
				<Input id="phone" name="phone" type="tel" value={phone} autocomplete="off" />
			</div>
		</div>
		<div class="space-y-1.5">
			<Label for="notes">Notes</Label>
			<Textarea id="notes" name="notes" value={notes} rows={3} />
		</div>
	</fieldset>

	{@render extra?.()}

	<div
		class="sticky bottom-0 -mx-4 flex gap-2 border-t bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
	>
		<Button type="submit" disabled={saving} class="flex-1 sm:flex-none">
			{saving ? 'Saving…' : submitLabel}
		</Button>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
		<Button variant="outline" href={cancelHref}>Cancel</Button>
	</div>
</form>
