import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { requestText } from '#lib/server/signatures.js';
import { GET } from './+server';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
beforeAll(() => {
  vi.stubEnv('DATA_DIR', dir);
  database().exec("INSERT INTO owners (id, name, phone, email, created_at) VALUES ('o1', 'A', '+1', 'a@b.co', 1)");
  database().prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', 'o1', ?, 1)").run(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
  database().exec("INSERT INTO commands (phone_id, command, role, name, given_at) VALUES ('p1', 'stolen', 'owner', 'A', 100)");
});
afterAll(() => {
  database().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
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

it('ends the wait by itself before the server would cut it off', async () => {
  const hold = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(hold.signal);
  try {
    const held = ask('4', '?after=1');
    await vi.waitFor(() => expect(timeout).toHaveBeenCalledOnce());
    expect(timeout.mock.calls[0][0]).toBeLessThan(30_000);
    hold.abort();
    expect((await held).status).toBe(204);
  } finally {
    timeout.mockRestore();
  }
});
