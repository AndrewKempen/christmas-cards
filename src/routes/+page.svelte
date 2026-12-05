<script lang="ts">
	import { resolve } from '$app/paths';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatAddress, statusLabels } from '#lib/season.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#if data.recipients.length === 0}
	<Card.Root>
		<Card.Header>
			<Card.Title>No recipients yet</Card.Title>
			<Card.Description>Start by importing your spreadsheet.</Card.Description>
		</Card.Header>
		<Card.Footer>
			<Button href={resolve('/import')}>Import spreadsheet</Button>
		</Card.Footer>
	</Card.Root>
{:else}
	<p class="mb-3 text-sm text-muted-foreground">{data.recipients.length} recipients</p>
	<ul class="divide-y rounded-lg border">
		{#each data.recipients as r (r.id)}
			<li class="flex items-start gap-3 p-3">
				<div class="min-w-0 flex-1">
					<p class="font-medium">{r.envelopeName}</p>
					<p class="truncate text-sm text-muted-foreground">
						{formatAddress(r).join(', ') || 'No address'}
					</p>
				</div>
				<div class="flex shrink-0 flex-col items-end gap-1">
					<Badge variant={r.status === 'pending' ? 'outline' : 'secondary'}>
						{statusLabels[r.status]}
					</Badge>
					{#if r.printRound}
						<span class="text-xs text-muted-foreground">Round {r.printRound}</span>
					{/if}
				</div>
			</li>
		{/each}
	</ul>
{/if}
