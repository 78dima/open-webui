import { test, expect } from '@playwright/test';
import { readCustomUI } from '../../src/lib/custom/config';

test('custom features require explicit booleans and ignore unknown properties', () => {
  for (const value of [undefined, null, [], true, 'true', 1]) {
    expect(readCustomUI(value)).toEqual({});
  }
  expect(readCustomUI({
    start: 'true', result_card: 1, brand: true, hide: ['arena'], unknown: true
  })).toEqual({});
  expect(readCustomUI({
    hello: true, start: false, result_card: true,
    brand: { name: '  Юрист РФ  ', suffix: false, about: true, community: 'false' },
    hide: { tech_ui: true, arena: true, temporary_chat: 'true', unknown: true }
  })).toEqual({
    hello: true, start: false, result_card: true,
    brand: { name: 'Юрист РФ', suffix: false, about: true }, hide: { tech_ui: true }
  });
});

test('legal-tools base cannot send the session token to another origin', () => {
  for (const legal_tools_base of [
    'https://example.org', '//example.org', '/\\example.org', '/legal-tools/../api',
    '/legal-tools/%2e%2e', '/legal-tools?redirect=https://example.org', '/legal-tools#fragment', '', '/'
  ]) {
    expect(readCustomUI({ legal_tools_base }).legal_tools_base).toBeUndefined();
  }
  expect(readCustomUI({ legal_tools_base: '/legal-tools/' }).legal_tools_base).toBe('/legal-tools');
  expect(readCustomUI({ legal_tools_base: '/services/legal-tools' }).legal_tools_base).toBe('/services/legal-tools');
});

test('event confirmation resets stale input value and emits strict boolean on confirm', async ({ page }) => {
  await page.goto('/?event-confirm');
  await page.waitForFunction(() => typeof (window as any).openEventDialog === 'function');
  const dialog = page.getByRole('dialog');

  const open = async (type: 'confirmation' | 'input', data: Record<string, unknown> = {}) => {
    await page.evaluate(
      ([t, d]) => {
        (window as any).__lastDialogPromise = (window as any).openEventDialog(t, d);
      },
      [type, data] as const
    );
    await expect(dialog).toBeVisible();
  };
  const result = () => page.evaluate(() => (window as any).__lastDialogPromise);

  // Step A: input select returns chosen string value
  await open('input', {
    title: 'Документы из описи',
    value: '1',
    input: {
      type: 'select',
      options: [
        { label: 'Документ 1', value: '1' },
        { label: 'Готово', value: '__case_done__' }
      ]
    }
  });
  await dialog.locator('select').selectOption('__case_done__');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  expect(await result()).toBe('__case_done__');

  // Step B: confirmation immediately after input hides input controls and returns strict boolean true
  await open('confirmation', { title: 'Подтвердить запуск', message: 'Запустить разбор?' });
  await expect(dialog.locator('select')).toHaveCount(0);
  await expect(dialog.locator('textarea')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  const confirmVal = await result();
  expect(typeof confirmVal).toBe('boolean');
  expect(confirmVal).toBe(true);

  // Step C: confirmation cancel returns strict boolean false
  await open('confirmation', { title: 'Подтвердить запуск', message: 'Запустить разбор?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await result()).toBe(false);

  // Step D: input textarea confirm and input select cancel
  await open('input', { title: 'Вопрос', placeholder: 'Введите вопрос' });
  await dialog.locator('textarea').fill('Вопрос по договору');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  expect(await result()).toBe('Вопрос по договору');

  await open('input', {
    title: 'Документы из описи',
    input: { type: 'select', options: [{ label: 'Документ 1', value: '1' }] }
  });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await result()).toBe(false);

  // Step E: input select -> confirmation Escape returns strict boolean false
  await open('input', {
    title: 'Документы из описи',
    value: '1',
    input: { type: 'select', options: [{ label: 'Документ 1', value: '1' }] }
  });
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  expect(await result()).toBe('1');
  await open('confirmation', { title: 'Подтвердить запуск', message: 'Запустить разбор?' });
  await page.keyboard.press('Escape');
  expect(await result()).toBe(false);
});
