<script lang="ts">
	import { setContext } from 'svelte';
	import { writable } from 'svelte/store';
	import SettingsThemeToggle from '../../src/lib/components/custom/SettingsThemeToggle.svelte';
	import UserSettingSection from '../../src/lib/components/chat/Settings/UserSettingSection.svelte';
	import UserSettingRow from '../../src/lib/components/chat/Settings/UserSettingRow.svelte';
	import UserSettingField from '../../src/lib/components/chat/Settings/UserSettingField.svelte';
	import { theme } from './stores';

	setContext('i18n', writable({ t: (s: string) => s }));
	export let role: 'user' | 'admin' = 'user';
	(window as any).setHarnessRole = (next: 'user' | 'admin') => {
		role = next;
		document.documentElement.toggleAttribute('data-custom-community-hidden', next === 'user');
		if (next === 'user') document.documentElement.setAttribute('data-custom-hide', 'tech_ui');
		else document.documentElement.removeAttribute('data-custom-hide');
	};
	(window as any).setHarnessRole(role);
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
							<div class="relative inline-flex" data-testid="settings-select-wrap">
								<select><option>Светлая</option></select>
								<svg width="14" height="14" aria-hidden="true"></svg>
							</div>
						</UserSettingRow>
						<UserSettingRow label="Цвета темы" description="Фон и текст">
							<input type="color" value="#ffffff" />
						</UserSettingRow>
						<UserSettingRow label="Период">
							<select data-testid="plain-select"><option>7d</option></select>
						</UserSettingRow>
						<UserSettingField label="Имя" description="Отображаемое имя">
							<input data-testid="plain-input" type="text" value="Юрист" />
						</UserSettingField>
						<UserSettingField label="Пароль">
							<div
								data-testid="sensitive-wrap"
								class="relative flex flex-1 h-7 items-center rounded-lg border px-2"
							>
								<input
									data-testid="sensitive-input"
									class="min-w-0 flex-1 bg-transparent password"
									type="password"
									value="secret"
								/>
								<button type="button" aria-label="Show"><svg width="14" height="14"></svg></button>
							</div>
						</UserSettingField>
					</UserSettingSection>

					<UserSettingSection data-setting-danger title="Опасная зона">
						<UserSettingRow label="Удалить все чаты" description="Действие необратимо">
							<button type="button" class="custom-settings-danger-btn">Удалить</button>
						</UserSettingRow>
					</UserSettingSection>

					<div data-testid="translate-cta">
						Couldn't find your language?
						<a href="https://docs.openwebui.com/contributing#translate-the-ui">Help us translate!</a>
					</div>

					<div class="custom-settings-account-avatar">
						<div class="flex flex-wrap items-center gap-2">
							<button type="button">Upload Photo</button>
							<span>·</span>
							<button type="button">Remove</button>
							<span>·</span>
							<button type="button">Initials</button>
							<span data-testid="gravatar-sep">·</span>
							<button type="button" data-testid="gravatar-btn">Gravatar</button>
						</div>
					</div>
				</div>
			</div>
		</div>
		<SettingsThemeToggle />
	</div>
</div>
