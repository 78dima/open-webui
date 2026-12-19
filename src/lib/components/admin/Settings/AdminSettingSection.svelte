<script lang="ts">
	export let title = '';
	export let first = false;
	export let className = '';
</script>

<section data-setting-section {...$$restProps} class="w-full {first ? '' : 'mt-8'} {className}"> <!-- ai-dvokat: card hook -->
	{#if title}
		<h3 class="mb-3 text-[0.8125rem] font-[450] text-base-900 dark:text-base-100">
			{title}
			<slot name="badge" />
		</h3>
	{/if}

	<div class="flex flex-col gap-2">
		<slot />
	</div>
</section>
