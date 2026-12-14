<script lang="ts">
	import { parseMathText, type MathNode } from '$lib/utils/mathText.js';

	/** Formula / value text using the `_{…}` / `^{…}` markup — see `parseMathText`. */
	let { text }: { text: string } = $props();

	let nodes = $derived(parseMathText(text));
</script>

{#snippet render(list: MathNode[])}
	{#each list as node, index (index)}
		{#if node.kind === 'text'}{node.text}{:else if node.kind === 'sub'}<sub
				>{@render render(node.children)}</sub
			>{:else}<sup>{@render render(node.children)}</sup>{/if}
	{/each}
{/snippet}

<span class="whitespace-normal">{@render render(nodes)}</span>
