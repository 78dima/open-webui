<script lang="ts">
	import { theme } from '$lib/stores';
	import { setTheme } from '$lib/utils/theme';
	import Switch from '$lib/components/common/Switch.svelte';
	import customRu from '$lib/custom/locales/ru-RU.json';

	const resolveDark = (value: string | undefined): boolean => {
		if (value === 'dark' || value === 'oled-dark') return true;
		if (value === 'light') return false;
		return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
	};

	let isDark = resolveDark($theme);
	$: isDark = resolveDark($theme);

	const handleToggle = (event: CustomEvent<boolean>) => {
		setTheme(event.detail ? 'dark' : 'light');
	};
</script>

<div class="custom-settings-theme-toggle" data-testid="settings-theme-toggle">
	<span class="custom-settings-theme-label">
		<svg
			class="custom-settings-theme-icon"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.75"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
		</svg>
		<span>{customRu.settings.darkTheme}</span>
	</span>
	<Switch
		bind:state={isDark}
		ariaLabel={customRu.settings.darkTheme}
		on:change={handleToggle}
	/>
</div>
