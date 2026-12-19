<script lang="ts">
	import { setContext } from 'svelte';
	import { writable } from 'svelte/store';
	import SettingsThemeToggle from '../../src/lib/components/custom/SettingsThemeToggle.svelte';
	import UserSettingSection from '../../src/lib/components/chat/Settings/UserSettingSection.svelte';
	import UserSettingRow from '../../src/lib/components/chat/Settings/UserSettingRow.svelte';
	import { theme } from './stores';

	setContext('i18n', writable({ t: (s: string) => s }));
	export let role: 'user' | 'admin' = 'user';
	(window as any).setHarnessRole = (next: 'user' | 'admin') => (role = next);
	(window as any).getTheme = () => {
		let val = '';
		const unsub = theme.subscribe((v) => (val = v));
		unsub();
		return val;
	};
</script>

<div class="custom-settings-modal custom-settings-modal--user">
	<div
		class="custom-settings-shell"
		data-custom-settings
		data-settings-role={role}
		data-settings-tab="general"
		data-mobile-step="desktop"
	>
		<div class="custom-settings-body">
			<div id="tab-general">
				<div class="overflow-y-auto">
					<UserSettingSection title="Основные" first>
						<UserSettingRow label="Тема" description="Выберите цветовую тему">
							<select><option>Светлая</option></select>
						</UserSettingRow>
						<UserSettingRow label="Цвета темы" description="Фон и текст">
							<input type="color" value="#ffffff" />
						</UserSettingRow>
						<UserSettingRow label="Язык">
							<select><option>Русский</option></select>
						</UserSettingRow>
					</UserSettingSection>

					<UserSettingSection data-setting-danger title="Опасная зона">
						<UserSettingRow label="Удалить все чаты" description="Действие необратимо">
							<button type="button" class="custom-settings-danger-btn">Удалить</button>
						</UserSettingRow>
					</UserSettingSection>
				</div>
			</div>
		</div>
		<SettingsThemeToggle />
	</div>
</div>
