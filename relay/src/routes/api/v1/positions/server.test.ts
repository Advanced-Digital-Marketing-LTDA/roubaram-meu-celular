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

it('stores a position from a paired phone', async () => {
  const path = '/api/v1/positions';
  const body = Buffer.from('{"time":7,"latitude":1,"longitude":2,"accuracy":3,"battery":4}');
  const signature = sign('sha256', Buffer.from(requestText({ method: 'POST', path, phoneId: 'p1', number: '1', body })), privateKey).toString('base64');
  const url = new URL(path, 'http://localhost');
  const request = new Request(url, { method: 'POST', headers: { 'x-rmc-phone': 'p1', 'x-rmc-number': '1', 'x-rmc-signature': signature }, body });
  const response = await POST({ request, url } as Parameters<typeof POST>[0]);
  expect(response.status).toBe(201);
  const stored = database().prepare('SELECT timeline.*, content FROM timeline LEFT JOIN media ON entry_id = id').get();
  expect(await response.json()).toEqual({ entryId: stored?.id, receivedAt: stored?.received_at });
  expect(stored).toMatchObject({ phone_id: 'p1', phone_time: 7, kind: 'position', details: '{"latitude":1,"longitude":2,"accuracy":3,"battery":4}', content: null });
});
