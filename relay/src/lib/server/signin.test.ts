import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareSchema } from './database';
import { hashPassword } from './passwords';
import { saveOwner } from './people';
import { contactWith, dropCode, endSession, newCode, ownerWith, personWith, savePassword, startSession, type NewCode } from './signin';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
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

const made = (phone: string, now: number) => newCode(db, phone, now) as NewCode;
const wrongFor = (code: string) => (code === '000000' ? '000001' : '000000');

describe('ownerWith', () => {
  it('knows the owner by number and password', async () => {
    expect(await ownerWith(db, OWNER, PASSWORD, START)).toEqual({ role: 'owner', ownerId });
  });

  it.each([[OWNER, 'outra senha'], [OWNER, null], [CONTACT, PASSWORD]])('refuses %s with %j', async (phone, password) => {
    expect(await ownerWith(db, phone, password, START)).toBe('wrong');
  });

  it.each([OWNER, '+5511900000009'])('allows 10 wrong passwords in 15 minutes for %s, also when they are sent at once', async phone => {
    const tries = Array.from({ length: 11 }, () => ownerWith(db, phone, 'curta', START));
    expect(await Promise.all(tries)).toEqual([...Array(10).fill('wrong'), 'too many']);
    expect(await ownerWith(db, phone, PASSWORD, START + 15 * MINUTE - 1)).toBe('too many');
    expect(await ownerWith(db, phone, PASSWORD, START + 15 * MINUTE)).not.toBe('too many');
  });

  it('does not count the tries it refuses, so the owner gets back in after 15 minutes', async () => {
    const tryTen = (now: number) => Promise.all(Array.from({ length: 10 }, () => ownerWith(db, OWNER, 'curta', now)));
    await tryTen(START);
    expect(await tryTen(START + 14 * MINUTE)).toEqual(Array(10).fill('too many'));
    expect(await ownerWith(db, OWNER, PASSWORD, START + 15 * MINUTE)).toMatchObject({ role: 'owner' });
  });

  it('refuses a password that is replaced while it is being checked', async () => {
    const next = await hashPassword('senha bem nova');
    const pending = ownerWith(db, OWNER, PASSWORD, START);
    savePassword(db, ownerId, next);
    expect(await pending).toBe('wrong');
  });

  it('counts each number apart, and does not count a right password', async () => {
    for (let index = 0; index < 10; index += 1) await ownerWith(db, CONTACT, 'curta', START);
    for (let index = 0; index < 9; index += 1) await ownerWith(db, OWNER, 'curta', START);
    expect(await ownerWith(db, OWNER, PASSWORD, START)).toMatchObject({ role: 'owner' });
    expect(await ownerWith(db, OWNER, PASSWORD, START)).toMatchObject({ role: 'owner' });
  });
});

describe('sign-in codes', () => {
  it('signs a contact in once', () => {
    const { id, code, isContact } = made(CONTACT, START);
    expect(isContact).toBe(true);
    expect(code).toMatch(/^\d{6}$/);
    expect(contactWith(db, id, code, START)).toEqual({ role: 'contact', phone: CONTACT });
    expect(contactWith(db, id, code, START)).toBeNull();
  });

  it('says when a number is no contact', () => {
    expect(made(OWNER, START).isContact).toBe(false);
  });

  it('gives every code 6 digits', () => {
    const codes = Array.from({ length: 200 }, (_, index) => made(`+55119${index}`, START).code);
    expect(codes.filter(code => !/^\d{6}$/.test(code))).toEqual([]);
  });

  it('gives a number the next code after a full minute', () => {
    made(CONTACT, START);
    expect(newCode(db, CONTACT, START + MINUTE - 1)).toBeNull();
    expect(newCode(db, CONTACT, START + MINUTE)).not.toBeNull();
  });

  it('works for 10 minutes', () => {
    const late = made(CONTACT, START);
    expect(contactWith(db, late.id, late.code, START + 10 * MINUTE)).toBeNull();
    expect(contactWith(db, late.id, late.code, START + 10 * MINUTE - 1)).not.toBeNull();
  });

  it.each([[4, true], [5, false]])('after %i wrong codes takes the right one: %s', (wrong, works) => {
    const { id, code } = made(CONTACT, START);
    for (let index = 0; index < wrong; index += 1) expect(contactWith(db, id, wrongFor(code), START)).toBeNull();
    expect(contactWith(db, id, code, START) !== null).toBe(works);
  });

  it('refuses a code used with the request of another code', () => {
    const first = made(CONTACT, START);
    const second = made(OWNER, START);
    expect(contactWith(db, second.id, first.code === second.code ? wrongFor(first.code) : first.code, START)).toBeNull();
    expect(contactWith(db, 'none', first.code, START)).toBeNull();
  });

  it('gives a number at most 1 code a minute and 5 an hour, whenever they are asked for', async () => {
    await fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 20 * MINUTE }), { maxLength: 40 }), waits => {
      db.exec('DELETE FROM sign_in_codes');
      const given: number[] = [];
      let now = START;
      for (const wait of waits) {
        now += wait;
        const recent = given.filter(time => time > now - HOUR);
        const allowed = recent.length < 5 && recent.every(time => time <= now - MINUTE);
        expect(newCode(db, CONTACT, now) !== null).toBe(allowed);
        if (allowed) given.push(now);
      }
    }));
  });

  it('counts each number apart, and forgets a code that was not sent', () => {
    const { id, code } = made(CONTACT, START);
    expect(newCode(db, OWNER, START)).not.toBeNull();
    expect(newCode(db, CONTACT, START)).toBeNull();
    dropCode(db, id);
    expect(contactWith(db, id, code, START)).toBeNull();
    expect(newCode(db, CONTACT, START)).not.toBeNull();
  });
});

describe('sessions', () => {
  const owner = () => ({ role: 'owner', ownerId }) as const;
  const contact = { role: 'contact', phone: CONTACT } as const;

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
});
