<script lang="ts">
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import CircleDotIcon from '@lucide/svelte/icons/circle-dot';
	import GiftIcon from '@lucide/svelte/icons/gift';
	import MailIcon from '@lucide/svelte/icons/mail';
	import MailWarningIcon from '@lucide/svelte/icons/mail-warning';
	import MergeIcon from '@lucide/svelte/icons/merge';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import UserPlusIcon from '@lucide/svelte/icons/user-plus';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import {
		describeEvent,
		groupByYear,
		type CurrentAddress,
		type EventDetail
	} from '#lib/history.js';
	import { seasonFor, statusLabels } from '#lib/season.js';
	import type { CardStatus } from '#lib/server/db/schema.js';

	type HistoryEvent = {
		id: number;
		year: number;
		at: number;
		by: string | null;
		detail: EventDetail;
	};

	let {
		events,
		cards,
		current
	}: {
		events: HistoryEvent[];
		/** How each year's card ended up, by year. */
		cards: Record<number, { status: CardStatus; printRound: number | null }>;
		/** The person as they are now, to fill in unchanged parts of an old address. */
		current: CurrentAddress;
	} = $props();

	const years = $derived.by(() => {
		const grouped = groupByYear(events);
		// A year with a card but no events (shouldn't happen after the backfill) still shows.
		for (const y of Object.keys(cards).map(Number)) {
			if (!grouped.some((g) => g.year === y)) grouped.push({ year: y, events: [] });
		}
		return grouped.sort((a, b) => b.year - a.year);
	});

	const iconFor = (d: EventDetail) => {
		if (d.kind === 'created') return UserPlusIcon;
		if (d.kind === 'changed') return PencilIcon;
		if (d.kind === 'archived' || d.kind === 'restored') return ArchiveIcon;
		if (d.kind === 'merged') return MergeIcon;
		if (d.kind === 'printed') return PrinterIcon;
		if (d.kind === 'card') {
			if (d.to.status === 'returned') return MailWarningIcon;
			if (d.to.status === 'hand_delivered') return GiftIcon;
			if (d.to.status === 'mailed') return MailIcon;
			if (d.to.status === 'to_mail' && d.to.round) return PrinterIcon;
		}
		return CircleDotIcon;
	};

	const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
	const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	/** Show the date only when it falls in that card season; imported past years have today's date. */
	const when = (e: HistoryEvent) =>
		seasonFor(new Date(e.at)) === e.year ? dateFmt.format(new Date(e.at)) : '';
	const who = (by: string | null) => (by ? by.split('@')[0] : '');

	const outcome = (year: number) => {
		const c = cards[year];
		if (!c) return null;
		const label = statusLabels[c.status];
		return c.printRound ? `${label}, round ${c.printRound}` : label;
	};
</script>

<section aria-labelledby="history-heading" class="mb-6">
	<h2 id="history-heading" class="mb-3 text-lg font-semibold">History</h2>
	{#if years.length === 0}
		<p class="text-sm text-muted-foreground">Nothing recorded yet.</p>
	{/if}
	<div class="space-y-5">
		{#each years as { year, events: list } (year)}
			<div>
				<div class="mb-2 flex flex-wrap items-center gap-2">
					<h3 class="text-sm font-medium">Christmas {year}</h3>
					{#if outcome(year)}
						<Badge variant={cards[year]?.status === 'returned' ? 'destructive' : 'secondary'}>
							{outcome(year)}
						</Badge>
					{/if}
				</div>
				<ol class="space-y-3 border-l pl-4">
					{#each list as e (e.id)}
						{@const d = describeEvent(e.detail, current)}
						{@const Icon = iconFor(e.detail)}
						<li class="relative">
							<span
								class="absolute top-0.5 -left-[1.6rem] flex size-5 items-center justify-center rounded-full border bg-background"
							>
								<Icon class="size-3 text-muted-foreground" />
							</span>
							<div class="flex flex-wrap items-baseline gap-x-2 text-sm">
								<span class="font-medium">{d.title}</span>
								<span class="text-xs text-muted-foreground" title={fullFmt.format(new Date(e.at))}>
									{[when(e), d.source, who(e.by) && `by ${who(e.by)}`].filter(Boolean).join(' · ')}
								</span>
							</div>
							{#if d.lines.length}
								<dl class="mt-1 space-y-0.5 text-xs">
									{#each d.lines as line, i (i)}
										<div class="flex flex-wrap gap-x-1.5">
											<dt class="text-muted-foreground">{line.label}:</dt>
											<dd class="min-w-0 break-words">
												{#if line.before !== undefined}
													<span class="text-muted-foreground line-through">
														{line.before || '(blank)'}
													</span>
													<span aria-label="changed to">→</span>
												{/if}
												<span>{line.after || '(blank)'}</span>
											</dd>
										</div>
									{/each}
								</dl>
							{/if}
						</li>
					{/each}
				</ol>
			</div>
		{/each}
	</div>
</section>
