import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { newPairingCode } from '#lib/server/pairing.js';
import { pairingText } from '#lib/server/signatures.js';
import { POST } from './+server';

const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
beforeAll(() => {
  vi.stubEnv('DATA_DIR', dir);
  database().exec("INSERT INTO owners (id, name, phone, email, created_at) VALUES ('o1', 'A', '+1', 'a@b.co', 1)");
});
afterAll(() => {
  database().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

const post = (body: string) => POST({ request: new Request('http://localhost/api/v1/pair', { method: 'POST', body }) } as Parameters<typeof POST>[0]);

it('pairs a phone and answers with its id', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const code = newPairingCode(database(), 'o1', Date.now());
  const response = await post(JSON.stringify({ code, publicKey: key, signature: sign('sha256', Buffer.from(pairingText(code, key)), privateKey).toString('base64') }));
  expect(response.status).toBe(201);
  const phone = database().prepare('SELECT id, owner_id, paired_at FROM phones').get();
  expect(await response.json()).toEqual({ phoneId: phone?.id });
  expect(phone?.owner_id).toBe('o1');
  expect(Math.abs(Date.now() - Number(phone?.paired_at))).toBeLessThan(60_000);
});

it('refuses a body that is not JSON', async () => {
  await expect(post('{')).rejects.toMatchObject({ status: 400 });
});
