import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { describe, expect, it, onTestFinished } from 'vitest';
import { prepareSchema } from './database';
import { isSameEmail, parseOtherEmails, parsePerson, saveOtherEmails, saveOwner } from './people';

const owner = { name: 'Ana', phone: '+5511900000001', whatsapp: null, email: 'ana@example.com' };
const contact = { name: 'Caio', phone: '+5511900000002', whatsapp: '+5511900000003', email: 'caio@example.com' };

function memoryDatabase() {
  const db = new DatabaseSync(':memory:');
  // Node crashes when a test worker stops with a database open.
  onTestFinished(() => db.close());
  prepareSchema(db);
  return db;
}

const typed = { name: ' Ana Souza ', phone: '+55 (11) 98765-4321', whatsapp: '+55 11 91234.5678', email: ' ana@example.com ' };

describe('parsePerson', () => {
  it('cleans up what was typed', () => {
    expect(parsePerson(typed)).toEqual({ person: { name: 'Ana Souza', phone: '+5511987654321', whatsapp: '+5511912345678', email: 'ana@example.com' } });
  });

  it.each([undefined, null, '', '  ', '+55 11 98765 4321'])('stores no WhatsApp number when it is %j, empty or the same as the phone', whatsapp => {
    expect(parsePerson({ ...typed, whatsapp })).toMatchObject({ person: { whatsapp: null } });
  });

  it.each([null, undefined, 'text', 5])('finds every required field wrong in %j', input => {
    expect(parsePerson(input)).toEqual({ invalid: ['name', 'phone', 'email'] });
  });

  it.each([
    ['name', ''], ['name', '   '], ['name', 'a'.repeat(101)], ['name', 'Ana\nSouza'], ['name', 'Ana\u200bSouza'], ['name', '\u202eanA'], ['name', 'Ana\u2028Souza'], ['name', 'Ana\u2029Souza'], ['name', '\u3164'], ['name', 5],
    ['phone', '11987654321'], ['phone', '+0511987654'], ['phone', '+1234567'], ['phone', '+1234567890123456'], ['phone', 'x+5511987654321'], ['phone', '+5511987654321x'], ['phone', 5511987654321],
    ['whatsapp', '11987654321'], ['whatsapp', 5],
    ['email', 'ana'], ['email', 'ana@example'], ['email', '@example.com'], ['email', 'ana@example.'], ['email', 'a b@example.com'], ['email', 'a,b@example.com'], ['email', 'ana@example.com,b@example.com'], ['email', `${'a'.repeat(243)}@example.com`], ['email', 5]
  ])('refuses the %s %j', (field, value) => {
    expect(parsePerson({ ...typed, [field]: value })).toEqual({ invalid: [field] });
  });

  it.each([['name', 'a'.repeat(100)], ['phone', '+12345678'], ['phone', '+123456789012345'], ['email', `${'a'.repeat(242)}@example.com`], ['email', 'a.b+c@mail.example.com.br']])('takes the %s %j as it is', (field, value) => {
    expect(parsePerson({ ...typed, [field]: value })).toMatchObject({ person: { [field]: value } });
  });

  it('gives a person it would accept again unchanged', async () => {
    const digits = fc.stringMatching(/^[1-9][0-9]{7,14}$/).map(number => `+${number}`);
    const input = fc.record({ name: fc.string(), phone: digits, whatsapp: fc.option(digits), email: fc.emailAddress() });
    await fc.assert(fc.property(input, value => {
      const result = parsePerson(value);
      if ('person' in result) expect(parsePerson(result.person)).toEqual(result);
      else expect(result.invalid.length).toBeGreaterThan(0);
    }));
  });
});

const address = fc.tuple(fc.stringMatching(/^[a-z]{1,8}$/), fc.stringMatching(/^[a-z]{1,8}$/)).map(([name, host]) => `${name}@${host}.com`);
// Few names, so that the same mailbox often comes up more than once.
const typedEmail = fc.tuple(fc.constantFrom(...'abcdefgh'), fc.constantFrom('', '+x', '+y')).chain(([name, tag]) => fc.constantFrom(`${name}${tag}@example.com`, `${name}${tag}@example.com`.toUpperCase()));

describe('parseOtherEmails', () => {
  it('keeps each mailbox once, whatever the spaces, empty places and capital letters, and takes at most 5', async () => {
    await fc.assert(fc.property(fc.array(typedEmail, { maxLength: 8 }), fc.constantFrom(',', ' , ', ',,', ',\n'), (emails, comma) => {
      const nameOf = (email: string) => email.charAt(0).toLowerCase();
      const mailboxes = new Set(emails.map(nameOf));
      const read = parseOtherEmails({ typed: emails.join(comma), mainEmail: 'main@example.com.br' });
      if (mailboxes.size > 5) expect(read).toBeNull();
      else expect(read?.map(nameOf)).toEqual([...mailboxes]);
    }));
  });

  it('refuses the whole list when one is the main email or no email at all', async () => {
    await fc.assert(fc.property(fc.uniqueArray(address, { maxLength: 3 }), address, fc.constantFrom('same', 'loud', 'text'), fc.nat(3), (emails, main, kind, place) => {
      const wrong = { same: main, loud: main.toUpperCase(), text: 'ana' }[kind];
      expect(parseOtherEmails({ typed: emails.toSpliced(place, 0, wrong).join(','), mainEmail: ` ${main} ` })).toBeNull();
    }));
  });
});

it('knows a mailbox by its address, whatever the capital letters or the tag after a plus sign', async () => {
  const tag = fc.stringMatching(/^(\+[a-z0-9+]{0,8})?$/);
  await fc.assert(fc.property(address, address, tag, tag, (one, other, first, second) => {
    const tagged = (email: string, text: string) => email.replace('@', `${text}@`);
    expect(isSameEmail(tagged(one, first), tagged(one.toUpperCase(), second))).toBe(true);
    expect(isSameEmail(tagged(one, first), tagged(other, second))).toBe(one === other);
  }));
});

const rows = (db: DatabaseSync, table: string) => db.prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row }));

describe('saving people', () => {
  it('stores the owner with the trusted contact', () => {
    const db = memoryDatabase();
    const id = saveOwner(db, owner, contact, 1000);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(rows(db, 'owners')).toEqual([{ id, ...owner, created_at: 1000 }]);
    expect(rows(db, 'contacts')).toEqual([{ owner_id: id, ...contact, updated_at: 1000 }]);
  });

  it('updates the owner who has the same phone number, and the contact', () => {
    const db = memoryDatabase();
    const id = saveOwner(db, owner, contact, 1000);
    const changed = { ...owner, name: 'Novo', whatsapp: '+5511900000009', email: 'novo@example.com' };
    const next = { ...contact, name: 'Outro' };
    expect(saveOwner(db, changed, next, 2000)).toBe(id);
    expect(rows(db, 'owners')).toEqual([{ id, ...changed, created_at: 1000 }]);
    expect(rows(db, 'contacts')).toEqual([{ owner_id: id, ...next, updated_at: 2000 }]);
  });

  it('keeps owners with different phone numbers apart', () => {
    const db = memoryDatabase();
    const first = saveOwner(db, owner, contact, 1000);
    const second = saveOwner(db, { ...owner, phone: '+5511900000008' }, contact, 1000);
    expect(second).not.toBe(first);
    expect(rows(db, 'contacts')).toHaveLength(2);
  });

  it('replaces every field of one owner contact and no other', () => {
    const db = memoryDatabase();
    const first = saveOwner(db, owner, contact, 1000);
    const second = saveOwner(db, { ...owner, phone: '+5511900000008' }, contact, 1000);
    const next = { name: 'Bia', phone: '+5511900000007', whatsapp: '+5511900000006', email: 'bia@example.com' };
    saveOwner(db, { ...owner, phone: '+5511900000008' }, next, 3000);
    expect(rows(db, 'contacts')).toEqual(expect.arrayContaining([{ owner_id: first, ...contact, updated_at: 1000 }, { owner_id: second, ...next, updated_at: 3000 }]));
  });

  it('removes the contact of only the owner who is saved without one', () => {
    const db = memoryDatabase();
    saveOwner(db, owner, contact, 1000);
    const other = saveOwner(db, { ...owner, phone: '+5511900000008' }, contact, 1000);
    saveOwner(db, owner, null, 2000);
    expect(rows(db, 'contacts')).toEqual([{ owner_id: other, ...contact, updated_at: 1000 }]);
  });

  it("replaces one owner's other emails and nobody else's", async () => {
    const db = memoryDatabase();
    const ids = [owner.phone, '+5511900000008'].map(phone => saveOwner(db, { ...owner, phone }, null, 1000));
    const stored = (id: string) => new Set(db.prepare('SELECT email FROM owner_other_emails WHERE owner_id = ?').all(id).map(row => row.email));
    const lists = fc.uniqueArray(address, { maxLength: 5 });
    await fc.assert(fc.property(lists, lists, lists, (first, second, others) => {
      saveOtherEmails(db, ids[1], others);
      for (const emails of [first, second]) {
        saveOtherEmails(db, ids[0], emails);
        expect(stored(ids[0])).toEqual(new Set(emails));
      }
      expect(stored(ids[1])).toEqual(new Set(others));
    }));
  });
});
