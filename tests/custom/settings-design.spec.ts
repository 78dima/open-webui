import { test, expect } from '@playwright/test';

test('SettingsDesign renders cards, safe row dividers, unified labels, SensitiveInput, select scoping and focus ring', async ({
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

	// Manual color picker row, translate CTA and Gravatar button are hidden for user role and restored for admin role.
	const colorRow = page.locator('#tab-general .group\\/setting-row:has(input[type="color"])');
	const translateCta = page.getByTestId('translate-cta');
	const gravatarBtn = page.getByTestId('gravatar-btn');
	const gravatarSep = page.getByTestId('gravatar-sep');
	await expect(colorRow).toBeHidden();
	await expect(translateCta).toBeHidden();
	await expect(gravatarBtn).toBeHidden();
	await expect(gravatarSep).toBeHidden();
	await page.evaluate(() => (window as any).setHarnessRole('admin'));
	await expect(colorRow).toBeVisible();
	await expect(translateCta).toBeVisible();
	await expect(gravatarBtn).toBeVisible();
	await expect(gravatarSep).toBeVisible();

	// UserSettingField label font-size matches UserSettingRow label font-size (14px).
	const rowLabelSize = await page
		.locator('section[data-setting-section] .group\\/setting-row > label')
		.first()
		.evaluate((el) => getComputedStyle(el).fontSize);
	const fieldLabelSize = await page
		.locator('section[data-setting-section] > div > div:has(> label):not(.group\\/setting-row) > label')
		.first()
		.evaluate((el) => getComputedStyle(el).fontSize);
	expect(fieldLabelSize).toBe(rowLabelSize);
	expect(fieldLabelSize).toBe('14px');

	// SensitiveInput outer wrapper is 36px while inner bg-transparent input has no nested border.
	const wrapHeight = await page
		.getByTestId('sensitive-wrap')
		.evaluate((el) => getComputedStyle(el).height);
	const innerBorder = await page
		.getByTestId('sensitive-input')
		.evaluate((el) => getComputedStyle(el).borderTopWidth);
	expect(wrapHeight).toBe('36px');
	expect(innerBorder).toBe('0px');

	// SettingsSelect has 9.5rem (152px) min-width; plain native select keeps auto/0px min-width.
	const settingsSelectMinW = await page
		.locator('[data-testid="settings-select-wrap"] > select')
		.evaluate((el) => getComputedStyle(el).minWidth);
	const plainSelectMinW = await page
		.getByTestId('plain-select')
		.evaluate((el) => getComputedStyle(el).minWidth);
	expect(settingsSelectMinW).toBe('152px');
	expect(['0px', 'auto']).toContain(plainSelectMinW);

	// Keyboard focus-visible produces a non-none boxShadow ring on input.
	await page.getByTestId('plain-input').focus();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Shift+Tab');
	const focusShadow = await page
		.getByTestId('plain-input')
		.evaluate((el) => getComputedStyle(el).boxShadow);
	expect(focusShadow).not.toBe('none');
});

test('SettingsThemeToggle label and switch toggle html.dark and update theme store', async ({
	page
}) => {
	await page.goto('/?settings-design');
	const sw = page.locator('[data-testid="settings-theme-toggle"] button[role="switch"]');
	const label = page.locator('.custom-settings-theme-label');
	await expect(sw).toBeVisible();
	await expect(sw).toHaveAttribute('data-state', 'unchecked');

	// Clicking the text label toggles the theme switch.
	await label.click();
	await expect
		.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
		.toBe(true);
	await expect.poll(() => page.evaluate(() => (window as any).getTheme())).toBe('dark');
	const darkCardBg = await page
		.locator('section[data-setting-section] > div')
		.first()
		.evaluate((el) => getComputedStyle(el).backgroundColor);
	expect(darkCardBg).toBe('rgb(32, 34, 44)');

	await sw.click();
	await expect
		.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
		.toBe(false);
	await expect.poll(() => page.evaluate(() => (window as any).getTheme())).toBe('light');
});
