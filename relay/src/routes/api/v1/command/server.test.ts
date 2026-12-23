import { generateKeyPairSync, sign } from 'node:crypto';
import { beforeAll, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { saveOwner } from '#lib/server/people.js';
import { requestText } from '#lib/server/signatures.js';
import { useDatabase } from '../../../../../test/relay.js';
import { GET } from './+server';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
useDatabase();
beforeAll(() => {
  const ana = { name: 'Ana', phone: '+5511900000001', whatsapp: null, email: 'ana@example.com' };
  const db = database();
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  db.prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', ?, ?, 1)").run(saveOwner(db, ana, ana, 1), key);
  db.exec("INSERT INTO commands (phone_id, command, role, name, given_at) VALUES ('p1', 'stolen', 'owner', 'Ana', 100)");
});

function ask(number: string, query: string, signal?: AbortSignal) {
  const path = `/api/v1/command${query}`;
  const signature = sign('sha256', Buffer.from(requestText({ method: 'GET', path, phoneId: 'p1', number, body: Buffer.alloc(0) })), privateKey).toString('base64');
  const url = new URL(path, 'http://localhost');
  const request = new Request(url, { headers: { 'x-rmc-phone': 'p1', 'x-rmc-number': number, 'x-rmc-signature': signature }, signal });
  return GET({ request, url } as Parameters<typeof GET>[0]);
}
const receivedAt = () => database().prepare('SELECT received_at FROM commands').get()?.received_at;

it('gives a paired phone its command, and notes when the phone says it has it', async () => {
  const response = await ask('1', '?after=0');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({ commandId: 1, command: 'stolen', givenAt: 100 });
  expect(receivedAt()).toBeNull();

  const end = new AbortController();
  const held = ask('2', '?after=1', end.signal);
  await vi.waitFor(() => expect(Math.abs(Number(receivedAt()) - Date.now())).toBeLessThan(60_000));
  end.abort();
  const nothing = await held;
  expect(nothing.status).toBe(204);
  expect(nothing.headers.get('cache-control')).toBe('no-store');
});

it('refuses a request without the last command id, and leaves its number free', async () => {
  await expect(ask('3', '')).rejects.toMatchObject({ status: 400 });
  expect((await ask('3', '?after=0')).status).toBe(200);
});

it('holds a request long enough that a phone asks seldom, and ends the wait before the server would cut it off', async () => {
  const hold = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(hold.signal);
  try {
    const held = ask('4', '?after=1');
    await vi.waitFor(() => expect(timeout).toHaveBeenCalledOnce());
    const [[holdMs]] = timeout.mock.calls;
    expect(holdMs).toBeGreaterThanOrEqual(20_000);
    expect(holdMs).toBeLessThan(30_000);
    hold.abort();
    expect((await held).status).toBe(204);
  } finally {
    timeout.mockRestore();
  }
});
