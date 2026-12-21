import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { requestText } from '#lib/server/signatures.js';
import { PUT } from './+server';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
beforeAll(() => {
  vi.stubEnv('DATA_DIR', dir);
  database().exec("INSERT INTO owners (id, name, phone, email, created_at) VALUES ('other', 'B', '+2', 'b@b.co', 1), ('o1', 'A', '+1', 'a@b.co', 1)");
  database().exec("INSERT INTO contacts (owner_id, name, phone, email, updated_at) VALUES ('other', 'D', '+3', 'd@b.co', 1)");
  database().prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', 'o1', ?, 1)").run(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
});
afterAll(() => {
  database().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

let number = 0;
function put(contact: unknown, headers: Record<string, string> = {}, sentAs = number + 1) {
  const body = JSON.stringify(contact);
  number = sentAs;
  const text = requestText({ method: 'PUT', path: '/api/v1/contact', phoneId: 'p1', number: String(number), body: Buffer.from(body) });
  const signature = sign('sha256', Buffer.from(text), privateKey).toString('base64');
  const request = new Request('http://localhost/api/v1/contact', { method: 'PUT', body, headers: { 'x-rmc-phone': 'p1', 'x-rmc-number': String(number), 'x-rmc-signature': signature, ...headers } });
  return PUT({ request } as Parameters<typeof PUT>[0]);
}
const contactOf = (owner: string) => ({ ...database().prepare('SELECT * FROM contacts WHERE owner_id = ?').get(owner) });
const stored = () => contactOf('o1');

it('stores the trusted contact of the phone owner, leaves every other owner alone and answers with it as stored', async () => {
  const response = await put({ name: ' Caio ', phone: '+55 11 90000-0002', email: 'caio@example.com' });
  const contact = { name: 'Caio', phone: '+5511900000002', whatsapp: null, email: 'caio@example.com' };
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(contact);
  const { updated_at, ...row } = stored();
  expect(row).toEqual({ owner_id: 'o1', ...contact, phone_id: 'p1', request_number: 1 });
  expect(Math.abs(Date.now() - Number(updated_at))).toBeLessThan(60_000);
  expect(contactOf('other')).toMatchObject({ name: 'D', updated_at: 1 });
});

it('names the wrong fields, not their values, and keeps the stored contact', async () => {
  const before = stored();
  await expect(put({ name: 'Bia', phone: '123', email: 'secret' })).rejects.toMatchObject({ status: 400, body: { message: 'Contact is not valid: phone, email' } });
  expect(stored()).toEqual(before);
});

it('refuses a contact with a wrong signature', async () => {
  const before = stored();
  await expect(put({ name: 'Bia', phone: '+5511900000004', email: 'bia@example.com' }, { 'x-rmc-signature': 'AAAA' })).rejects.toMatchObject({ status: 401 });
  expect(stored()).toEqual(before);
});

it('refuses an update that arrives after a newer one, and keeps the newer contact', async () => {
  const contact = { name: 'Novo', phone: '+5511900000005', email: 'novo@example.com' };
  await put(contact, {}, 20);
  await expect(put({ ...contact, name: 'Velho' }, {}, 19)).rejects.toMatchObject({ status: 409, body: { message: 'Contact was replaced by a newer request' } });
  expect(stored()).toMatchObject({ name: 'Novo' });
});
