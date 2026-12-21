import { test, expect } from '@playwright/test';
import {
	HIDE_KEYS,
	hideFor,
	hideSetting,
	hideSettingsTab
} from '../../src/lib/custom/visibility';

const hide = Object.fromEntries(HIDE_KEYS.map((key) => [key, true]));

test('visibility is user-only, strict and covers active custom hide keys', () => {
	for (const role of ['admin', 'pending', undefined])
		expect(hideFor({ hide }, role, 'tech_ui')).toBe(false);
	expect(hideFor({ hide: { tech_ui: 'true' } }, 'user', 'tech_ui')).toBe(false);
	expect(hideSettingsTab('about', { hide }, 'user')).toBe(true);
	expect(hideSettingsTab('about', { hide }, 'admin')).toBe(false);
	expect(hideSettingsTab('audio', { hide }, 'user')).toBe(false);
	expect(hideSetting('settings.personal.about.title', { hide }, 'user')).toBe(true);
	expect(hideSetting('settings.personal.about.title', { hide }, 'admin')).toBe(false);
	expect(hideSetting('settings.personal.dataControls.sharedChats.label', { hide }, 'user')).toBe(
		true
	);
	expect(hideSetting('settings.personal.dataControls.sharedChats.label', { hide }, 'admin')).toBe(
		false
	);
	expect(hideSetting('settings.personal.dataControls.exportChats.label', { hide }, 'user')).toBe(
		true
	);
	expect(hideSetting('settings.personal.dataControls.exportChats.label', { hide }, 'admin')).toBe(
		false
	);
	expect(
		hideSetting('settings.personal.archivedChats.exportArchivedChats.label', { hide }, 'user')
	).toBe(true);
	expect(
		hideSetting('settings.personal.archivedChats.exportArchivedChats.label', { hide }, 'admin')
	).toBe(false);
	expect(
		hideSetting('settings.personal.interface.temporaryChatByDefault.label', { hide }, 'user')
	).toBe(false);
});

test('user sees only allowed workspace links and controls; admin and disabled flags restore them', async ({
	page
}) => {
	await page.goto('/?visibility');
	await page.waitForFunction(() => typeof (window as any).setUser === 'function');
	await page.evaluate(
		({ hide }) => {
			(window as any).setConfig({ custom_ui: { hide } });
			(window as any).setUser({ role: 'user' });
		},
		{ hide }
	);
	for (const name of ['Tools', 'Functions', 'Prompts'])
		await expect(page.getByRole('link', { name, exact: true })).toBeHidden();
	for (const name of ['Knowledge', 'Skills'])
		await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
	for (const name of ['Temporary chat', 'About', 'Integrations', 'Tech UI'])
		await expect(page.getByRole('button', { name, exact: true })).toBeHidden();
	await page.evaluate(() => (window as any).setUser({ role: 'admin' }));
	for (const name of ['Tools', 'Functions', 'Prompts'])
		await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
	for (const name of ['Temporary chat', 'About', 'Integrations', 'Tech UI'])
		await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
	await page.evaluate(() => {
		(window as any).setUser({ role: 'user' });
		(window as any).setConfig({ custom_ui: {} });
	});
	await expect(page.getByRole('link', { name: 'Tools', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'About' })).toBeVisible();
});
