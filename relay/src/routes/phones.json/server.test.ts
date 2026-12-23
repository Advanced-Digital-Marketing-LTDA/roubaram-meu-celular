import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { saveOwner } from '#lib/server/people.js';
import { startSession } from '#lib/server/sessions.js';
import { GET } from './+server';

const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
let token: string;
beforeAll(() => {
  vi.stubEnv('DATA_DIR', dir);
  const person = { name: 'Ana', phone: '+5511900000001', whatsapp: null, email: 'a@example.com' };
  const ownerId = saveOwner(database(), person, person, 1);
  database().prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', ?, 'k', 1)").run(ownerId);
  token = startSession(database(), { role: 'owner', ownerId }, Date.now());
});
afterAll(() => {
  database().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

const ask = (session?: string) => GET({ cookies: { get: (name: string) => (name === 'rmc-session' ? session : undefined) } } as unknown as Parameters<typeof GET>[0]);

it('gives whoever is signed in their phones, and nobody else', async () => {
  const answer = await ask(token);
  expect(answer.headers.get('cache-control')).toBe('private, no-store');
  expect(await answer.json()).toMatchObject({ signedIn: { role: 'owner', phones: [{ phoneId: 'p1' }] } });
  for (const session of [undefined, 'other']) expect(await (await ask(session)).json()).toEqual({ signedIn: null });
});
