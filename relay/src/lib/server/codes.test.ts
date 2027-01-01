import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { dropCode, newCode, personWithCode, takeCode, type NewCode, type Purpose } from './codes';
import { prepareSchema } from './database';
import { saveOtherEmails, saveOwner } from './people';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = 1_766_400_000_000;
const OWNER = '+5511900000001';
const CONTACT = '+5511900000002';
const person = (phone: string) => ({ name: 'Ana', phone, whatsapp: null, email: 'ana@example.com' });
let db: DatabaseSync;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  prepareSchema(db);
  saveOwner(db, person(OWNER), person(CONTACT), 1);
});
// Node crashes when a test worker stops with a database open.
afterEach(() => db.close());

const ask = (phone: string, now: number, network = '203.0.113.7') => newCode(db, { phone, purpose: 'contact' }, { network, now });
const made = (phone: string, now: number) => ask(phone, now) as NewCode;
const contactWith = (sent: Pick<NewCode, 'id' | 'code'>, now: number) => personWithCode(db, { ...sent, role: 'contact' }, now);
const isGiven = (answer: ReturnType<typeof ask>) => 'code' in answer;
const wrongFor = (code: string) => (code === '000000' ? '000001' : '000000');

it('signs a contact in once', () => {
  const { id, code } = made(CONTACT, START);
  expect(code).toMatch(/^\d{6}$/);
  expect(contactWith({ id, code }, START)).toEqual({ role: 'contact', phone: CONTACT });
  expect(contactWith({ id, code }, START)).toBeNull();
});

const emails = fc.uniqueArray(fc.nat().map(number => `box${number}@example.com`), { minLength: 1, maxLength: 5 });
const PURPOSES: Purpose[] = ['contact', 'owner', 'stop'];

it('sends an owner code to every other email, never the main one, and a contact code only to the contact', async () => {
  await fc.assert(fc.property(emails, emails, (others, [contactEmail]) => {
    db.exec('DELETE FROM sign_in_codes');
    const ownerId = saveOwner(db, person(OWNER), { ...person(CONTACT), email: contactEmail }, 1);
    saveOtherEmails(db, ownerId, others);
    const sentTo = (who: { phone: string; purpose: Purpose }) => (newCode(db, who, { network: '203.0.113.7', now: START }) as NewCode).to;
    for (const purpose of ['owner', 'stop'] as const) {
      expect(new Set(sentTo({ phone: OWNER, purpose }))).toEqual(new Set(others));
      expect(sentTo({ phone: CONTACT, purpose })).toEqual([]);
    }
    expect(sentTo({ phone: CONTACT, purpose: 'contact' })).toEqual([contactEmail]);
    expect(sentTo({ phone: OWNER, purpose: 'contact' })).toEqual([]);
  }));
});

it("sends a contact's code to the email saved last, whichever owner it was saved for", async () => {
  await fc.assert(fc.property(fc.uniqueArray(fc.integer({ min: 2, max: 1_000_000 }), { minLength: 2, maxLength: 5 }), times => {
    db.exec('DELETE FROM sign_in_codes');
    times.forEach((time, index) => saveOwner(db, person(`+55118000000${index}0`), { ...person(CONTACT), email: `saved${time}@example.com` }, time));
    expect(made(CONTACT, START).to).toEqual([`saved${Math.max(...times)}@example.com`]);
    db.exec('DELETE FROM contacts');
  }));
});

it('takes a code only for what it was sent for, and no longer once the people are saved again', async () => {
  await fc.assert(fc.property(fc.constantFrom(...PURPOSES), fc.constantFrom(...PURPOSES), fc.boolean(), (purpose, used, isSavedAgain) => {
    db.exec('DELETE FROM sign_in_codes');
    const phone = purpose === 'contact' ? CONTACT : OWNER;
    const { id, code } = newCode(db, { phone, purpose }, { network: '203.0.113.7', now: START }) as NewCode;
    if (isSavedAgain) saveOwner(db, person(OWNER), person(CONTACT), 2);
    expect(takeCode(db, { id, code, purpose: used }, START)).toBe(used === purpose && !isSavedAgain ? phone : null);
  }));
});

it('signs an owner in with their own code, and nobody in with the code of a number that has no owner', () => {
  const ownerId = saveOwner(db, person(OWNER), null, 1);
  for (const [phone, expected] of [[OWNER, { role: 'owner', ownerId }], ['+5511900000009', null]] as const) {
    const { id, code } = newCode(db, { phone, purpose: 'owner' }, { network: '203.0.113.7', now: START }) as NewCode;
    expect(personWithCode(db, { id, code: wrongFor(code), role: 'owner' }, START)).toBeNull();
    expect(personWithCode(db, { id, code, role: 'owner' }, START)).toEqual(expected);
  }
});

it('lets an owner who just signed in with a code ask for one to stop, but not for two alike', () => {
  const askFor = (purpose: Purpose) => newCode(db, { phone: OWNER, purpose }, { network: '203.0.113.7', now: START });
  for (const purpose of PURPOSES) expect(isGiven(askFor(purpose))).toBe(true);
  for (const purpose of PURPOSES) expect(askFor(purpose)).toEqual({ tooMany: 'in a minute' });
});

it('gives every code 6 digits', () => {
  const codes = Array.from({ length: 200 }, (_, index) => made(CONTACT, START + index * HOUR).code);
  expect(codes.filter(code => !/^\d{6}$/.test(code))).toEqual([]);
});

it('gives a number the next code after a full minute', () => {
  made(CONTACT, START);
  expect(ask(CONTACT, START + MINUTE - 1)).toEqual({ tooMany: 'in a minute' });
  expect(isGiven(ask(CONTACT, START + MINUTE))).toBe(true);
});

it('works for 10 minutes', () => {
  const late = made(CONTACT, START);
  expect(contactWith({ id: late.id, code: late.code }, START + 10 * MINUTE)).toBeNull();
  expect(contactWith({ id: late.id, code: late.code }, START + 10 * MINUTE - 1)).not.toBeNull();
});

it.each([[4, true], [5, false]])('after %i wrong codes takes the right one: %s', (wrong, works) => {
  const { id, code } = made(CONTACT, START);
  for (let index = 0; index < wrong; index += 1) expect(contactWith({ id, code: wrongFor(code) }, START)).toBeNull();
  expect(contactWith({ id, code }, START) !== null).toBe(works);
});

it('refuses a code used with the request of another code', () => {
  const first = made(CONTACT, START);
  const second = made(CONTACT, START + MINUTE);
  expect(contactWith({ id: second.id, code: first.code === second.code ? wrongFor(first.code) : first.code }, START + MINUTE)).toBeNull();
  expect(contactWith({ id: 'none', code: first.code }, START)).toBeNull();
});

it('gives a visitor at most 1 code of a kind a minute and 5 in all an hour for a number, whenever they are asked for', async () => {
  const asks = fc.array(fc.tuple(fc.integer({ min: 0, max: 20 * MINUTE }), fc.constantFrom(...PURPOSES)), { maxLength: 40 });
  await fc.assert(fc.property(asks, steps => {
    db.exec('DELETE FROM sign_in_codes');
    const given: { time: number; purpose: Purpose }[] = [];
    let now = START;
    for (const [wait, purpose] of steps) {
      now += wait;
      const recent = given.filter(({ time }) => time > now - HOUR);
      const allowed = recent.length < 5 && recent.every(code => code.purpose !== purpose || code.time <= now - MINUTE);
      expect(isGiven(newCode(db, { phone: CONTACT, purpose }, { network: '203.0.113.7', now }))).toBe(allowed);
      if (allowed) given.push({ time: now, purpose });
    }
  }));
});

it('counts each number apart, and forgets a code that was not sent', () => {
  const { id, code } = made(CONTACT, START);
  expect(isGiven(ask(OWNER, START))).toBe(true);
  expect(isGiven(ask(CONTACT, START))).toBe(false);
  dropCode(db, id);
  expect(contactWith({ id, code }, START)).toBeNull();
  expect(isGiven(ask(CONTACT, START))).toBe(true);
});

it('counts codes whose tries are used up', () => {
  for (let index = 0; index < 5; index += 1) {
    const { id, code } = made(CONTACT, START + index * MINUTE);
    for (let tries = 0; tries < 5; tries += 1) contactWith({ id, code: wrongFor(code) }, START + index * MINUTE);
  }
  expect(isGiven(ask(CONTACT, START + 5 * MINUTE))).toBe(false);
});

it('gives the contact a code while a stranger elsewhere uses up their own', () => {
  for (let index = 0; index < 5; index += 1) expect(isGiven(ask(CONTACT, START + index * MINUTE, '198.51.100.9'))).toBe(true);
  expect(ask(CONTACT, START + 4 * MINUTE, '198.51.100.9')).toEqual({ tooMany: 'for this number from this network' });
  expect(isGiven(ask(CONTACT, START + 4 * MINUTE))).toBe(true);
});

it('gives a network at most 30 codes an hour for all numbers together', () => {
  for (let index = 10; index < 40; index += 1) expect(isGiven(newCode(db, { phone: `+55119000000${index}`, purpose: PURPOSES[index % 3] }, { network: '203.0.113.7', now: START }))).toBe(true);
  expect(ask(CONTACT, START + HOUR - 1)).toEqual({ tooMany: 'from this network' });
  expect(isGiven(ask(CONTACT, START + HOUR - 1, '198.51.100.9'))).toBe(true);
  expect(isGiven(ask(CONTACT, START + HOUR))).toBe(true);
});

it('gives a number at most 20 codes an hour for all networks together', () => {
  for (let index = 0; index < 20; index += 1) expect(isGiven(newCode(db, { phone: CONTACT, purpose: PURPOSES[index % 3] }, { network: `198.51.100.${index}`, now: START }))).toBe(true);
  expect(ask(CONTACT, START + HOUR - 1)).toEqual({ tooMany: 'for this number from all networks' });
  expect(isGiven(ask(OWNER, START + HOUR - 1))).toBe(true);
  expect(isGiven(ask(CONTACT, START + HOUR))).toBe(true);
});
