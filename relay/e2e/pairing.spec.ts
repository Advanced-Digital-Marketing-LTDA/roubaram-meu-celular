import type { Page } from '@playwright/test';
import { encode } from 'uqr';
import { expect, test } from './fixtures.js';
import { codeIn, fillForm, newNumber, newPhone, ownerPassword, setupKey, submitForm } from './parear.js';

const fitsViewport = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('a phone pairs with the QR code, which works only once', async ({ page, request, baseURL }) => {
  await fillForm(page);
  expect(await fitsViewport(page)).toBe(true);
  const { status, html } = await submitForm(page);
  expect(status).toBe(200);
  const code = codeIn(html);
  const link = `${baseURL}/parear#${code}`;

  await expect(page.locator('main svg')).toBeVisible();
  expect(await fitsViewport(page)).toBe(true);
  const drawn = await page.locator('main svg path').getAttribute('d');
  const squares = [...String(drawn).matchAll(/M(\d+) (\d+)/g)].map(([, x, y]) => `${x},${y}`);
  const expected = encode(link, { ecc: 'M', border: 4 }).data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`${x},${y}`] : [])));
  expect(squares).toEqual(expected);

  const phone = newPhone();
  const pair = () => phone.pair(request, code);
  const paired = await pair();
  expect(paired.status()).toBe(201);
  expect((await paired.json()).phoneId).toMatch(/^[0-9a-f-]{36}$/);
  const repeated = await pair();
  expect(repeated.status()).toBe(403);
  // The id comes from the hook that logs the refusal.
  expect((await repeated.json()).id).toMatch(/^[0-9a-f-]{36}$/);
});

test.describe('wrong setup key', () => {
  test.use({ allowedResponses: [{ path: '/parear', status: 403 }] });

  test('a wrong setup key gives no QR code, keeps what was typed and clears the key', async ({ page }) => {
    const values = await fillForm(page, { setupKey: 'wrong' });
    const { status, html } = await submitForm(page);
    expect(status).toBe(403);
    expect(html).not.toContain('/parear#');
    await expect(page.locator('main svg')).toHaveCount(0);
    await expect(page.locator('input[aria-invalid="true"]')).toHaveAttribute('name', 'setupKey');
    await expect(page.locator('input[name="setupKey"]')).toHaveValue('');
    await expect(page.locator('input[name="ownerPhone"]')).toHaveValue(values.ownerPhone);
  });
});

test.describe('wrong field', () => {
  test.use({ allowedResponses: [{ path: '/parear', status: 400 }] });

  test('a wrong number is marked, and the form goes through once it is fixed', async ({ page }) => {
    await fillForm(page, { contactPhone: '11987654321' });
    expect((await submitForm(page)).status).toBe(400);
    const marked = page.locator('input[aria-invalid="true"]');
    await expect(marked).toHaveCount(1);
    await expect(marked).toHaveAttribute('name', 'contactPhone');
    await marked.fill(newNumber());
    await page.locator('input[name="setupKey"]').fill(setupKey);
    await page.locator('input[name="ownerPassword"]').fill(ownerPassword);
    expect((await submitForm(page)).status).toBe(200);
    await expect(page.locator('main svg')).toBeVisible();
  });

  test('a password that is too short is announced', async ({ page }) => {
    // Seven letters, sent as nine characters, so the browser's own length check lets them through.
    await fillForm(page, { ownerPassword: 'coração'.normalize('NFD') });
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect((await submitForm(page)).status).toBe(400);
    await expect(page.locator('input[aria-invalid="true"]')).toHaveAttribute('name', 'ownerPassword');
    await expect(page.getByRole('alert')).toHaveAttribute('id', 'ownerPassword-hint');
  });
});
