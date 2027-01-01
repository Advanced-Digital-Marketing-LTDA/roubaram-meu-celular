import { beforeAll, expect, it } from 'vitest';
import { database } from '#lib/server/database.js';
import { saveOwner } from '#lib/server/people.js';
import { startSession } from '#lib/server/sessions.js';
import { useDatabase } from '../../../test/relay.js';
import { GET } from './+server';

useDatabase();
const tokens = { owner: '', contact: '' };
beforeAll(() => {
  const person = { name: 'Ana', phone: '+5511900000001', whatsapp: null, email: 'a@example.com' };
  const phone = '+5511900000002';
  const ownerId = saveOwner(database(), person, { ...person, phone }, 1);
  database().prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', ?, 'k', 1)").run(ownerId);
  tokens.owner = startSession(database(), { role: 'owner', ownerId }, Date.now());
  tokens.contact = startSession(database(), { role: 'contact', phone }, Date.now());
});

const ask = (session?: string) => GET({ cookies: { get: (name: string) => (name === 'rmc-session' ? session : undefined) } } as unknown as Parameters<typeof GET>[0]);

it('gives whoever is signed in their phones, and nobody else', async () => {
  const answers = await Promise.all([tokens.owner, tokens.contact, 'other', undefined].map(ask));
  for (const answer of answers) expect(answer.headers.get('cache-control')).toBe('private, no-store');
  const phones = [expect.objectContaining({ phoneId: 'p1' })];
  expect(await Promise.all(answers.map(answer => answer.json()))).toEqual([{ signedIn: { role: 'owner', canStop: false, phones } }, { signedIn: { role: 'contact', canStop: true, phones } }, { signedIn: null }, { signedIn: null }]);
});
