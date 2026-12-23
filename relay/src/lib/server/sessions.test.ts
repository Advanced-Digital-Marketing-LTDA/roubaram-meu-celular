import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { prepareSchema } from './database';
import { hashPassword } from './passwords';
import { saveOwner } from './people';
import { endSession, personWith, startSession } from './sessions';
import { ownerWith, savePassword } from './signin';

const HOUR = 3_600_000;
const START = 1_766_400_000_000;
const OWNER = '+5511900000001';
const CONTACT = '+5511900000002';
const PASSWORD = 'segredo longo';
const person = (phone: string) => ({ name: 'Ana', phone, whatsapp: null, email: 'ana@example.com' });
let db: DatabaseSync;
let ownerId: string;
const owner = () => ({ role: 'owner', ownerId }) as const;
const contact = { role: 'contact', phone: CONTACT } as const;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  prepareSchema(db);
  ownerId = saveOwner(db, person(OWNER), person(CONTACT), 1);
});
// Node crashes when a test worker stops with a database open.
afterEach(() => db.close());

it('keeps each person signed in for 12 hours, and stores no token', () => {
  for (const signedIn of [owner(), contact]) {
    const token = startSession(db, signedIn, START);
    expect(personWith(db, token, START + 12 * HOUR - 1)).toEqual(signedIn);
    expect(personWith(db, token, START + 12 * HOUR)).toBeNull();
    expect(JSON.stringify(db.prepare('SELECT * FROM sessions').all())).not.toContain(token);
  }
});

it('knows nobody without a token or by an unknown one', () => {
  startSession(db, contact, START);
  expect(personWith(db, undefined, START)).toBeNull();
  expect(personWith(db, 'other', START)).toBeNull();
});

it('ends only the session that is signed out', () => {
  const [first, second] = [startSession(db, contact, START), startSession(db, contact, START)];
  endSession(db, first);
  expect(personWith(db, first, START)).toBeNull();
  expect(personWith(db, second, START)).toEqual(contact);
});

it('shuts out a contact who was replaced, and the owner whose password was set again', async () => {
  const other = saveOwner(db, person('+5511900000005'), person('+5511900000006'), 1);
  const tokens = [startSession(db, owner(), START), startSession(db, contact, START), startSession(db, { role: 'owner', ownerId: other }, START)];
  saveOwner(db, person(OWNER), person('+5511900000003'), 2);
  savePassword(db, ownerId, await hashPassword('senha bem nova'));
  expect(tokens.map(token => personWith(db, token, START))).toEqual([null, null, { role: 'owner', ownerId: other }]);
  expect(await ownerWith(db, OWNER, PASSWORD, START)).toBe('wrong');
  expect(await ownerWith(db, OWNER, 'senha bem nova', START)).toEqual(owner());
});

it('removes expired sessions when another starts', () => {
  startSession(db, contact, START);
  startSession(db, contact, START + 12 * HOUR);
  expect(db.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 1 });
});
