<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { SIGNED_OUT_MESSAGE } from '#lib/signed-out.js';

	const signedOut = $derived(page.error?.message === SIGNED_OUT_MESSAGE);
</script>

<Card.Root>
	<Card.Header>
		<Card.Title>
			{signedOut ? 'Please sign in again' : `Something went wrong (${page.status})`}
		</Card.Title>
		<Card.Description>{page.error?.message}</Card.Description>
	</Card.Header>
	<Card.Footer>
		<Button onclick={() => location.reload()}>{signedOut ? 'Reload and sign in' : 'Reload'}</Button>
	</Card.Footer>
</Card.Root>
