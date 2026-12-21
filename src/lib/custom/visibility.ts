import { readCustomUI, type CustomUI } from './config';
export type HideKey = keyof NonNullable<CustomUI['hide']>;
export const HIDE_KEYS: HideKey[] = [
	'workspace_tools',
	'workspace_functions',
	'workspace_prompts',
	'settings_about',
	'temporary_chat',
	'tool_details',
	'integrations',
	'tech_ui'
];
/** Presentation only: this does not grant or revoke backend permissions. */
export function hideFor(raw: unknown, role: string | undefined, key: HideKey): boolean {
	return role === 'user' && readCustomUI(raw).hide?.[key] === true;
}
export function hideSettingsTab(id: string, raw: unknown, role?: string): boolean {
	return id === 'about' && hideFor(raw, role, 'settings_about');
}
export function hideSetting(key: string, raw: unknown, role?: string): boolean {
	return (
		(hideFor(raw, role, 'settings_about') && key.startsWith('settings.personal.about.')) ||
		(hideFor(raw, role, 'tech_ui') &&
			(key.startsWith('settings.personal.dataControls.sharedChats.') ||
				key.startsWith('settings.personal.dataControls.exportChats.') ||
				key.startsWith('settings.personal.archivedChats.exportArchivedChats.')))
	);
}
