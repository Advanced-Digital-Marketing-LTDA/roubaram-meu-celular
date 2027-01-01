import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { prepareSchema } from './database';
import { saveOwner } from './people';
import { endSession, endSessionsOf, personWith, startSession } from './sessions';

const HOUR = 3_600_000;
const START = 1_766_400_000_000;
const OWNER = '+5511900000001';
const CONTACT = '+5511900000002';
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

it('shuts out a contact who was replaced, and an owner whose sessions are ended', () => {
  const other = { role: 'owner', ownerId: saveOwner(db, person('+5511900000005'), person('+5511900000006'), 1) } as const;
  const otherContact = { role: 'contact', phone: '+5511900000006' } as const;
  const tokens = [owner(), contact, other, otherContact].map(signedIn => startSession(db, signedIn, START));
  saveOwner(db, person(OWNER), person('+5511900000003'), 2);
  endSessionsOf(db, ownerId);
  expect(tokens.map(token => personWith(db, token, START))).toEqual([null, null, other, otherContact]);
});

it('signs a contact out whenever they are saved again, and nobody else', async () => {
  const phones = fc.uniqueArray(fc.integer({ min: 10, max: 99 }).map(number => `+55119000000${number}`), { minLength: 2, maxLength: 5 });
  await fc.assert(fc.property(phones, fc.nat(), ([saved, ...others], box) => {
    const ownerOf = (phone: string) => person(phone.replace('+5511', '+5521'));
    for (const phone of [saved, ...others]) saveOwner(db, ownerOf(phone), person(phone), 1);
    const signIn = (phone: string) => ({ phone, token: startSession(db, { role: 'contact', phone }, START) });
    const [again, rest] = [signIn(saved), others.map(signIn)];
    saveOwner(db, ownerOf(saved), { ...person(saved), email: `box${box}@example.com` }, 2);
    expect(personWith(db, again.token, START)).toBeNull();
    for (const { phone, token } of rest) expect(personWith(db, token, START)).toEqual({ role: 'contact', phone });
  }));
});

it('removes expired sessions when another starts', () => {
  startSession(db, contact, START);
  startSession(db, contact, START + 12 * HOUR);
  expect(db.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 1 });
});
