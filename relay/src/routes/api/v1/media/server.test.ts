import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { requestText } from '#lib/server/signatures.js';
import { POST } from './+server';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
beforeAll(() => {
  vi.stubEnv('DATA_DIR', dir);
  database().exec("INSERT INTO owners (id, name, phone, email, created_at) VALUES ('o1', 'A', '+1', 'a@b.co', 1)");
  database().prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', 'o1', ?, 1)").run(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
});
afterAll(() => {
  database().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

it('stores a file from a paired phone with the fields of its query', async () => {
  const path = '/api/v1/media?kind=photo&time=7&camera=front';
  const body = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const signature = sign('sha256', Buffer.from(requestText({ method: 'POST', path, phoneId: 'p1', number: '1', body })), privateKey).toString('base64');
  const url = new URL(path, 'http://localhost');
  const request = new Request(url, { method: 'POST', headers: { 'x-rmc-phone': 'p1', 'x-rmc-number': '1', 'x-rmc-signature': signature }, body });
  const response = await POST({ request, url } as Parameters<typeof POST>[0]);
  expect(response.status).toBe(201);
  const stored = database().prepare('SELECT timeline.*, content FROM timeline LEFT JOIN media ON entry_id = id').get();
  expect(await response.json()).toEqual({ entryId: stored?.id, receivedAt: stored?.received_at });
  expect(stored).toMatchObject({ phone_id: 'p1', phone_time: 7, kind: 'photo', details: '{"camera":"front"}', content: body });
});
