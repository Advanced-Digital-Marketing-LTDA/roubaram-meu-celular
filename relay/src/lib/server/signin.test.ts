import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareSchema } from './database';
import { hashPassword } from './passwords';
import { saveOwner } from './people';
import { personWith, startSession } from './sessions';
import { ownerWith, savePassword } from './signin';

const MINUTE = 60_000;
const START = 1_766_400_000_000;
const OWNER = '+5511900000001';
const CONTACT = '+5511900000002';
const PASSWORD = 'segredo longo';
const hash = await hashPassword(PASSWORD);
const person = (phone: string) => ({ name: 'Ana', phone, whatsapp: null, email: 'ana@example.com' });
let db: DatabaseSync;
let ownerId: string;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  prepareSchema(db);
  ownerId = saveOwner(db, person(OWNER), person(CONTACT), 1);
  savePassword(db, ownerId, hash);
});
// Node crashes when a test worker stops with a database open.
afterEach(() => db.close());

const NETWORK = '203.0.113.7';
const signIn = (phone: string, password: unknown, now = START, network = NETWORK) => ownerWith(db, { phone, password }, { network, now });
/** Tries a wrong password so many times at once, and counts how many were checked. */
async function guess(times: number, phone: string, network = NETWORK, now = START) {
  const answers = await Promise.all(Array.from({ length: times }, () => signIn(phone, 'curta', now, network)));
  return answers.filter(answer => answer === 'wrong').length;
}

describe('ownerWith', () => {
  it('knows the owner by number and password', async () => {
    expect(await signIn(OWNER, PASSWORD)).toEqual({ role: 'owner', ownerId });
  });

  it.each([[OWNER, 'outra senha'], [OWNER, null], [CONTACT, PASSWORD]])('refuses %s with %j', async (phone, password) => {
    expect(await signIn(phone, password)).toBe('wrong');
  });

  it.each([OWNER, '+5511900000009'])('allows 10 wrong passwords in 15 minutes for %s', async phone => {
    expect(await guess(11, phone)).toBe(10);
    expect(await signIn(phone, PASSWORD, START + 15 * MINUTE - 1)).toEqual({ tooMany: 'for this number from this network' });
    expect(await signIn(phone, 'curta', START + 15 * MINUTE)).toBe('wrong');
  });

  it('counts tries before the slow check, so many at once cannot pass the limit', async () => {
    const answers = await Promise.all(Array.from({ length: 11 }, () => signIn(OWNER, 'outra senha')));
    expect(answers.filter(answer => answer === 'wrong')).toHaveLength(10);
  });

  it('keeps counting earlier wrong passwords after a right one', async () => {
    await guess(9, OWNER);
    expect(await signIn(OWNER, PASSWORD)).toMatchObject({ role: 'owner' });
    expect(await guess(2, OWNER)).toBe(1);
  });

  it('lets the owner in while a stranger elsewhere uses up their own tries', async () => {
    expect(await guess(20, OWNER, '198.51.100.9')).toBe(10);
    expect(await signIn(OWNER, PASSWORD)).toMatchObject({ role: 'owner' });
  });

  it('allows 100 wrong passwords for a number from all networks together', async () => {
    for (let index = 0; index < 10; index += 1) expect(await guess(10, OWNER, `198.51.100.${index}`)).toBe(10);
    expect(await signIn(OWNER, PASSWORD)).toEqual({ tooMany: 'for this number from all networks' });
    expect(await signIn(CONTACT, PASSWORD)).toBe('wrong');
  });

  it('allows 30 wrong passwords from a network for all numbers together', async () => {
    for (let index = 0; index < 3; index += 1) expect(await guess(10, `+551190000001${index}`)).toBe(10);
    expect(await signIn(OWNER, PASSWORD)).toEqual({ tooMany: 'from this network' });
    expect(await signIn(OWNER, PASSWORD, START, '198.51.100.9')).toMatchObject({ role: 'owner' });
  });

  it('does not count the tries it refuses, so the owner gets back in after 15 minutes', async () => {
    await guess(10, OWNER);
    expect(await guess(10, OWNER, NETWORK, START + 14 * MINUTE)).toBe(0);
    expect(await signIn(OWNER, PASSWORD, START + 15 * MINUTE)).toMatchObject({ role: 'owner' });
  });

  it('refuses a password that is replaced while it is being checked', async () => {
    const next = await hashPassword('senha bem nova');
    const pending = signIn(OWNER, PASSWORD);
    savePassword(db, ownerId, next);
    expect(await pending).toBe('wrong');
  });

  it('counts each number apart, and does not count a right password', async () => {
    await guess(10, CONTACT);
    await guess(9, OWNER);
    expect(await signIn(OWNER, PASSWORD)).toMatchObject({ role: 'owner' });
    expect(await signIn(OWNER, PASSWORD)).toMatchObject({ role: 'owner' });
  });
});

it('ends the sessions of an owner whose password is set again, and takes only the new one', async () => {
  const token = startSession(db, { role: 'owner', ownerId }, START);
  savePassword(db, ownerId, await hashPassword('senha bem nova'));
  expect(personWith(db, token, START)).toBeNull();
  expect(await signIn(OWNER, PASSWORD)).toBe('wrong');
  expect(await signIn(OWNER, 'senha bem nova')).toEqual({ role: 'owner', ownerId });
});
