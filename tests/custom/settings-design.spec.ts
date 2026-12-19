import { test, expect } from '@playwright/test';

test('SettingsDesign renders cards, safe row dividers, danger card and user-only color picker hiding', async ({
	page
}) => {
	await page.goto('/?settings-design');
	await page.waitForSelector('[data-custom-settings]');

	const card = page.locator('section[data-setting-section] > div').first();
	const cardStyle = await card.evaluate((el) => {
		const s = getComputedStyle(el);
		return { borderRadius: s.borderRadius, borderTopWidth: s.borderTopWidth };
	});
	expect(cardStyle.borderRadius).toBe('14px');
	expect(cardStyle.borderTopWidth).toBe('1px');

	// Description <p> directly following a row must NOT have a top border separating it from its row.
	const descBorderTop = await page
		.locator('section[data-setting-section] .group\\/setting-row + p')
		.first()
		.evaluate((el) => getComputedStyle(el).borderTopWidth);
	expect(descBorderTop).toBe('0px');

	// Distinct subsequent row MUST have a divider top border.
	const nextRowBorderTop = await page
		.locator('section[data-setting-section] > div > .group\\/setting-row')
		.nth(1)
		.evaluate((el) => getComputedStyle(el).borderTopWidth);
	expect(nextRowBorderTop).toBe('1px');

	// Danger section has distinct border and tinted background.
	const dangerBg = await page
		.locator('section[data-setting-danger] > div')
		.evaluate((el) => getComputedStyle(el).backgroundColor);
	expect(dangerBg).toBe('rgb(255, 249, 249)');

	// Manual color picker row is hidden for user role and restored for admin role.
	const colorRow = page.locator('#tab-general .group\\/setting-row:has(input[type="color"])');
	await expect(colorRow).toBeHidden();
	await page.evaluate(() => (window as any).setHarnessRole('admin'));
	await expect(colorRow).toBeVisible();
});

test('SettingsThemeToggle switches html.dark and updates theme store', async ({ page }) => {
	await page.goto('/?settings-design');
	const sw = page.locator('[data-testid="settings-theme-toggle"] button[role="switch"]');
	await expect(sw).toBeVisible();
	await expect(sw).toHaveAttribute('data-state', 'unchecked');

	await sw.click();
	await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);
	await expect.poll(() => page.evaluate(() => (window as any).getTheme())).toBe('dark');
	const darkCardBg = await page
		.locator('section[data-setting-section] > div')
		.first()
		.evaluate((el) => getComputedStyle(el).backgroundColor);
	expect(darkCardBg).toBe('rgb(32, 34, 44)');

	await sw.click();
	await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(false);
	await expect.poll(() => page.evaluate(() => (window as any).getTheme())).toBe('light');
});
