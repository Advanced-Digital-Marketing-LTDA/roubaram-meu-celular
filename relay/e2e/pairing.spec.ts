import { generateKeyPairSync, randomInt, sign } from 'node:crypto';
import type { Page } from '@playwright/test';
import { encode } from 'uqr';
import { pairingText, requestText } from '../src/lib/server/signatures.js';
import { expect, test } from './fixtures.js';

const setupKey = process.env.SETUP_KEY;
if (!setupKey) throw new Error('Set SETUP_KEY to the setup key of the running relay');

const newNumber = () => `+5511${randomInt(100_000_000, 1_000_000_000)}`;

async function fillForm(page: Page, changes: Record<string, string> = {}) {
  const values = {
    setupKey, ownerName: 'Ana', ownerPhone: newNumber(), ownerWhatsapp: '', ownerEmail: 'ana@example.com',
    contactName: 'Caio', contactPhone: newNumber(), contactWhatsapp: newNumber(), contactEmail: 'caio@example.com', ...changes
  };
  await page.goto('/parear', { waitUntil: 'networkidle' });
  for (const [name, value] of Object.entries(values)) await page.locator(`input[name="${name}"]`).fill(value as string);
  return values;
}

async function submitForm(page: Page) {
  const answer = page.waitForResponse(response => response.request().method() === 'POST');
  await page.locator('form button').click();
  const response = await answer;
  return { status: response.status(), html: await response.text() };
}

const fitsViewport = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('a phone pairs once with the QR code and then only its own new signed requests are taken', async ({ page, request, baseURL }) => {
  await fillForm(page);
  expect(await fitsViewport(page)).toBe(true);
  const { status, html } = await submitForm(page);
  expect(status).toBe(200);
  const code = /\/parear#([\w-]{43})/.exec(html)?.[1];
  if (!code) throw new Error('The page holds no pairing link');
  const link = `${baseURL}/parear#${code}`;

  await expect(page.locator('main svg')).toBeVisible();
  expect(await fitsViewport(page)).toBe(true);
  const drawn = await page.locator('main svg path').getAttribute('d');
  const squares = [...String(drawn).matchAll(/M(\d+) (\d+)/g)].map(([, x, y]) => `${x},${y}`);
  const expected = encode(link, { ecc: 'M', border: 4 }).data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`${x},${y}`] : [])));
  expect(squares).toEqual(expected);

  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const signText = (text: string) => sign('sha256', Buffer.from(text), privateKey).toString('base64');
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const pair = () => request.post('/api/v1/pair', { data: { code, publicKey: key, signature: signText(pairingText(code, key)) } });
  const paired = await pair();
  expect(paired.status()).toBe(201);
  const { phoneId } = await paired.json();
  expect((await pair()).status()).toBe(403);

  const path = '/api/v1/contact';
  const contact = { name: 'Bia', phone: newNumber(), whatsapp: null, email: 'bia@example.com' };
  const body = JSON.stringify(contact);
  const headers = (number: string) => ({
    'content-type': 'application/json', 'x-rmc-phone': phoneId, 'x-rmc-number': number,
    'x-rmc-signature': signText(requestText({ method: 'PUT', path, phoneId, number, body: Buffer.from(body) }))
  });
  const put = (sent: string, sentHeaders: Record<string, string>) => request.put(path, { data: Buffer.from(sent), headers: sentHeaders });

  const stored = await put(body, headers('2'));
  expect(stored.status()).toBe(200);
  expect(await stored.json()).toEqual(contact);
  // Number 1 is older than the contact stored with number 2.
  expect((await put(body, headers('1'))).status()).toBe(409);
  const repeated = await put(body, headers('2'));
  expect(repeated.status()).toBe(409);
  // The id comes from the hook that logs the refusal.
  expect((await repeated.json()).id).toMatch(/^[0-9a-f-]{36}$/);
  expect((await put(body.replace('Bia', 'Eva'), headers('3'))).status()).toBe(401);
  expect((await put(body, { 'content-type': 'application/json' })).status()).toBe(401);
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
    expect((await submitForm(page)).status).toBe(200);
    await expect(page.locator('main svg')).toBeVisible();
  });
});
