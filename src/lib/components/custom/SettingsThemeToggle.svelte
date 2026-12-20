<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import { theme } from '$lib/stores';
	import { setTheme } from '$lib/utils/theme';
	import Switch from '$lib/components/common/Switch.svelte';
	import customRu from '$lib/custom/locales/ru-RU.json';

	const i18n = getContext<any>('i18n');

	const readSystemDark = (): boolean =>
		typeof window !== 'undefined' && typeof window.matchMedia === 'function'
			? window.matchMedia('(prefers-color-scheme: dark)').matches
			: false;

	let systemDark = readSystemDark();

	const resolveDark = (value: string | undefined, osDark: boolean): boolean => {
		if (value === 'dark' || value === 'oled-dark') return true;
		if (value === 'light') return false;
		return osDark;
	};

	let isDark = resolveDark($theme, systemDark);
	$: isDark = resolveDark($theme, systemDark);
	$: labelText = $i18n?.t ? $i18n.t('Dark theme') : customRu.settings.darkTheme;

	onMount(() => {
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		systemDark = mq.matches;
		const onChange = (event: MediaQueryListEvent) => {
			systemDark = event.matches;
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	const handleToggle = (event: CustomEvent<boolean>) => {
		setTheme(event.detail ? 'dark' : 'light');
	};
</script>

<div class="custom-settings-theme-toggle" data-testid="settings-theme-toggle">
	<label for="settings-dark-theme-switch" class="custom-settings-theme-label">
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
		<span>{labelText}</span>
	</label>
	<Switch
		id="settings-dark-theme-switch"
		bind:state={isDark}
		ariaLabel={labelText}
		on:change={handleToggle}
	/>
</div>
