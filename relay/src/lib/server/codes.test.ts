import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { contactWith, dropCode, newCode, type NewCode } from './codes';
import { prepareSchema } from './database';
import { saveOwner } from './people';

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

const ask = (phone: string, now: number, network = '203.0.113.7') => newCode(db, phone, { network, now });
const made = (phone: string, now: number) => ask(phone, now) as NewCode & { code: string };
const isGiven = (answer: ReturnType<typeof ask>) => 'code' in answer;
const wrongFor = (code: string) => (code === '000000' ? '000001' : '000000');

it('signs a contact in once', () => {
  const { id, code } = made(CONTACT, START);
  expect(code).toMatch(/^\d{6}$/);
  expect(contactWith(db, id, code, START)).toEqual({ role: 'contact', phone: CONTACT });
  expect(contactWith(db, id, code, START)).toBeNull();
});

it('has no code to send to a number that is no contact', () => {
  expect(ask(OWNER, START)).toEqual({ id: expect.any(String), code: null });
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
  const second = made(CONTACT, START + MINUTE);
  expect(contactWith(db, second.id, first.code === second.code ? wrongFor(first.code) : first.code, START + MINUTE)).toBeNull();
  expect(contactWith(db, 'none', first.code, START)).toBeNull();
});

it('gives a visitor at most 1 code a minute and 5 an hour for a number, whenever they are asked for', async () => {
  await fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 20 * MINUTE }), { maxLength: 40 }), waits => {
    db.exec('DELETE FROM sign_in_codes');
    const given: number[] = [];
    let now = START;
    for (const wait of waits) {
      now += wait;
      const recent = given.filter(time => time > now - HOUR);
      const allowed = recent.length < 5 && recent.every(time => time <= now - MINUTE);
      expect(isGiven(ask(CONTACT, now))).toBe(allowed);
      if (allowed) given.push(now);
    }
  }));
});

it('counts each number apart, and forgets a code that was not sent', () => {
  const { id, code } = made(CONTACT, START);
  expect(isGiven(ask(OWNER, START))).toBe(true);
  expect(isGiven(ask(CONTACT, START))).toBe(false);
  dropCode(db, id);
  expect(contactWith(db, id, code, START)).toBeNull();
  expect(isGiven(ask(CONTACT, START))).toBe(true);
});

it('counts codes whose tries are used up', () => {
  for (let index = 0; index < 5; index += 1) {
    const { id, code } = made(CONTACT, START + index * MINUTE);
    for (let tries = 0; tries < 5; tries += 1) contactWith(db, id, wrongFor(code), START + index * MINUTE);
  }
  expect(isGiven(ask(CONTACT, START + 5 * MINUTE))).toBe(false);
});

it('gives the contact a code while a stranger elsewhere uses up their own', () => {
  for (let index = 0; index < 5; index += 1) expect(isGiven(ask(CONTACT, START + index * MINUTE, '198.51.100.9'))).toBe(true);
  expect(ask(CONTACT, START + 4 * MINUTE, '198.51.100.9')).toEqual({ tooMany: 'for this number from this network' });
  expect(isGiven(ask(CONTACT, START + 4 * MINUTE))).toBe(true);
});

it('gives a network at most 30 codes an hour for all numbers together', () => {
  for (let index = 10; index < 40; index += 1) expect(isGiven(ask(`+55119000000${index}`, START))).toBe(true);
  expect(ask(CONTACT, START + HOUR - 1)).toEqual({ tooMany: 'from this network' });
  expect(isGiven(ask(CONTACT, START + HOUR - 1, '198.51.100.9'))).toBe(true);
  expect(isGiven(ask(CONTACT, START + HOUR))).toBe(true);
});

it('gives a number at most 20 codes an hour for all networks together', () => {
  for (let index = 0; index < 20; index += 1) expect(isGiven(ask(CONTACT, START, `198.51.100.${index}`))).toBe(true);
  expect(ask(CONTACT, START + HOUR - 1)).toEqual({ tooMany: 'for this number from all networks' });
  expect(isGiven(ask(OWNER, START + HOUR - 1))).toBe(true);
  expect(isGiven(ask(CONTACT, START + HOUR))).toBe(true);
});
