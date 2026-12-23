import { generateKeyPairSync, randomInt, sign } from 'node:crypto';
import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { pairingText } from '../src/lib/server/signatures.js';

function readSetupKey(): string {
  const key = process.env.SETUP_KEY;
  if (!key) throw new Error('Set SETUP_KEY to the setup key of the running relay');
  return key;
}
export const setupKey = readSetupKey();

export const ownerPassword = 'segredo longo';

export const newNumber = () => `+5511${randomInt(100_000_000, 1_000_000_000)}`;

export async function fillForm(page: Page, changes: Record<string, string> = {}) {
  const values = {
    setupKey, ownerPassword, ownerName: 'Ana', ownerPhone: newNumber(), ownerWhatsapp: '', ownerEmail: 'ana@example.com',
    contactName: 'Caio', contactPhone: newNumber(), contactWhatsapp: newNumber(), contactEmail: 'caio@example.com', ...changes
  };
  await page.goto('/parear', { waitUntil: 'networkidle' });
  for (const [name, value] of Object.entries(values)) await page.locator(`input[name="${name}"]`).fill(value as string);
  return values;
}

export async function submitForm(page: Page) {
  const answer = page.waitForResponse(response => response.request().method() === 'POST');
  await page.locator('form button').click();
  const response = await answer;
  return { status: response.status(), html: await response.text() };
}

/** The pairing code in the page a sent form answers with. */
export function codeIn(html: string): string {
  const code = /\/parear#([\w-]{43})/.exec(html)?.[1];
  if (!code) throw new Error('The page holds no pairing link');
  return code;
}

/** A phone's key pair, as the app makes it. */
export function newPhone() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const signText = (text: string) => sign('sha256', Buffer.from(text), privateKey).toString('base64');
  const pair = (request: APIRequestContext, code: string) =>
    request.post('/api/v1/pair', { data: { code, publicKey: key, signature: signText(pairingText(code, key)) } });
  return { signText, pair };
}

/** Pairs a new phone through /parear, and gives its id, a way to sign, and the numbers of its owner and contact. */
export async function pairedPhone(page: Page, request: APIRequestContext) {
  const { ownerPhone, contactPhone } = await fillForm(page);
  const { signText, pair } = newPhone();
  const answer = await pair(request, codeIn((await submitForm(page)).html));
  expect(answer.status()).toBe(201);
  return { phoneId: (await answer.json()).phoneId as string, signText, ownerPhone, contactPhone };
}
