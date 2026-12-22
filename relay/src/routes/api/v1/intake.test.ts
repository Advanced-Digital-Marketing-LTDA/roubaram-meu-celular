import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { requestText } from '#lib/server/signatures.js';
import { POST as sendEvent } from './events/+server';
import { POST as sendMedia } from './media/+server';
import { POST as sendPosition } from './positions/+server';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
beforeAll(() => {
  vi.stubEnv('DATA_DIR', dir);
  database().exec("INSERT INTO owners (id, name, phone, email, created_at) VALUES ('o1', 'A', '+1', 'a@b.co', 1)");
  database().prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', 'o1', ?, 1)").run(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
});
beforeEach(() => database().exec('DELETE FROM media; DELETE FROM timeline; DELETE FROM request_numbers; UPDATE phones SET highest_number = 0'));
afterAll(() => {
  database().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const routes = [
  { path: '/api/v1/positions', send: sendPosition, body: Buffer.from('{"time":7,"latitude":1,"longitude":2,"accuracy":3,"battery":4}'), stored: { kind: 'position', details: '{"latitude":1,"longitude":2,"accuracy":3,"battery":4}', content: null } },
  { path: '/api/v1/events', send: sendEvent, body: Buffer.from('{"time":7,"name":"sim-removed"}'), stored: { kind: 'event', details: '{"name":"sim-removed","detail":null}', content: null } },
  { path: '/api/v1/media?kind=photo&time=7', send: sendMedia, body: photo, stored: { kind: 'photo', details: '{}', content: new Uint8Array(photo) } }
];

async function post({ path, send, body }: (typeof routes)[number], { number = '1', sent = body as Buffer | ReadableStream } = {}) {
  const url = `http://localhost${path}`;
  const signature = sign('sha256', Buffer.from(requestText({ method: 'POST', path, phoneId: 'p1', number, body })), privateKey).toString('base64');
  const request = new Request(url, { method: 'POST', headers: { 'x-rmc-phone': 'p1', 'x-rmc-number': number, 'x-rmc-signature': signature }, body: sent instanceof ReadableStream ? sent : new Uint8Array(sent), duplex: 'half' } as RequestInit);
  return send({ request, url: new URL(url) } as Parameters<typeof sendPosition>[0] & Parameters<typeof sendEvent>[0] & Parameters<typeof sendMedia>[0]);
}
const entries = () => database().prepare('SELECT timeline.*, content FROM timeline LEFT JOIN media ON entry_id = id').all().map(row => ({ ...row }));

it.each(routes)('$path stores what a paired phone sends, stamped with the relay time', async route => {
  const before = Date.now();
  const response = await post(route);
  expect(response.status).toBe(201);
  const { entryId, receivedAt, ...rest } = await response.json();
  expect(rest).toEqual({});
  expect(receivedAt).toBeGreaterThanOrEqual(before);
  expect(receivedAt).toBeLessThanOrEqual(Date.now());
  expect(entries()).toEqual([{ id: entryId, phone_id: 'p1', received_at: receivedAt, phone_time: 7, ...route.stored }]);
});

it.each(routes)('$path stamps a slow request when all of it has arrived', async route => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    const sent = new ReadableStream({
      pull(controller) {
        clock.mockReturnValue(9000);
        controller.enqueue(new Uint8Array(route.body));
        controller.close();
      }
    }, { highWaterMark: 0 });
    expect((await (await post(route, { sent })).json()).receivedAt).toBe(9000);
  } finally {
    clock.mockRestore();
  }
});

it.each(routes)('$path stores nothing from a request that is changed on the way, or sent twice', async route => {
  await expect(post(route, { sent: Buffer.concat([route.body, Buffer.from(' ')]) })).rejects.toMatchObject({ status: 401 });
  expect(entries()).toEqual([]);
  await post(route);
  await expect(post(route)).rejects.toMatchObject({ status: 409 });
  expect(entries()).toHaveLength(1);
});

it.each(routes)('$path leaves the request number free when the content is not valid', async route => {
  await expect(post({ ...route, body: Buffer.from('nonsense') })).rejects.toMatchObject({ status: 400 });
  expect(entries()).toEqual([]);
  expect((await post(route)).status).toBe(201);
});

it('stores no timeline entry when its file cannot be saved', async () => {
  database().exec("CREATE TRIGGER full BEFORE INSERT ON media BEGIN SELECT RAISE(ABORT, 'disk is full'); END");
  try {
    await expect(post(routes[2])).rejects.toThrow('disk is full');
  } finally {
    database().exec('DROP TRIGGER full');
  }
  expect(entries()).toEqual([]);
  expect((await post(routes[2])).status).toBe(201);
});
