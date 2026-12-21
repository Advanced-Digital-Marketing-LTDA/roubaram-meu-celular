import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { describe, expect, it, onTestFinished } from 'vitest';
import { prepareSchema } from './database';
import { parsePerson, saveContact, saveOwner } from './people';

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

const rows = (db: DatabaseSync, table: string) => db.prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row }));

describe('saving people', () => {
  it('stores the owner with the trusted contact', () => {
    const db = memoryDatabase();
    const id = saveOwner(db, owner, contact, 1000);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(rows(db, 'owners')).toEqual([{ id, ...owner, created_at: 1000 }]);
    expect(rows(db, 'contacts')).toEqual([{ owner_id: id, ...contact, updated_at: 1000, phone_id: null, request_number: null }]);
  });

  it('updates the owner who has the same phone number, and the contact', () => {
    const db = memoryDatabase();
    const id = saveOwner(db, owner, contact, 1000);
    const changed = { ...owner, name: 'Novo', whatsapp: '+5511900000009', email: 'novo@example.com' };
    const next = { ...contact, name: 'Outro' };
    expect(saveOwner(db, changed, next, 2000)).toBe(id);
    expect(rows(db, 'owners')).toEqual([{ id, ...changed, created_at: 1000 }]);
    expect(rows(db, 'contacts')).toEqual([{ owner_id: id, ...next, updated_at: 2000, phone_id: null, request_number: null }]);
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
    saveContact(db, second, next, 3000, null);
    expect(rows(db, 'contacts')).toEqual(expect.arrayContaining([{ owner_id: first, ...contact, updated_at: 1000, phone_id: null, request_number: null }, { owner_id: second, ...next, updated_at: 3000, phone_id: null, request_number: null }]));
  });

  describe('from phones', () => {
    const from = (phoneId: string, number: number) => ({ phoneId, number });
    const setUp = () => {
      const db = memoryDatabase();
      const id = saveOwner(db, owner, contact, 1000);
      for (const phone of ['p1', 'p2']) db.prepare('INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES (?, ?, ?, 1)').run(phone, id, phone);
      const save = (name: string, source: { phoneId: string; number: number } | null) => saveContact(db, id, { ...contact, name }, 2000, source);
      return { db, id, save, name: () => rows(db, 'contacts')[0].name };
    };

    it('refuses an update older than the one the same phone sent last, and keeps the newer contact', () => {
      const { save, name } = setUp();
      expect(save('Novo', from('p1', 6))).toBe(true);
      expect(save('Velho', from('p1', 5))).toBe(false);
      expect(name()).toBe('Novo');
      expect(save('Outro', from('p1', 7))).toBe(true);
      expect(save('Velho', from('p1', 6))).toBe(false);
      expect(name()).toBe('Outro');
    });

    it('takes updates from another phone or the relay page in the order they arrive', () => {
      const { save, name } = setUp();
      save('Um', from('p1', 6));
      expect(save('Dois', from('p2', 1))).toBe(true);
      expect(save('Tres', from('p1', 2))).toBe(true);
      expect(save('Quatro', null)).toBe(true);
      expect(save('Cinco', from('p1', 1))).toBe(true);
      expect(name()).toBe('Cinco');
    });

    it('lets the relay page replace the owner and contact after a phone did', () => {
      const { db, id, save, name } = setUp();
      save('Um', from('p1', 6));
      expect(saveOwner(db, owner, contact, 3000)).toBe(id);
      expect(name()).toBe(contact.name);
    });
  });
});
