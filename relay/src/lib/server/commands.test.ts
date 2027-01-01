import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { giveCommand, nextCommand, noteReceived, phonesOf, readAfter, stopperOf } from './commands';
import { prepareSchema } from './database';
import { saveOtherEmails, saveOwner } from './people';

const CONTACT = '+5511900000002';
const person = (name: string, phone: string) => ({ name, phone, whatsapp: null, email: 'a@example.com' });
const refusal = (status: number, message: string) => expect.objectContaining({ status, body: expect.objectContaining({ message }) });
const contact = { role: 'contact', phone: CONTACT } as const;
const never = new AbortController().signal;
let db: DatabaseSync;
let owner: { role: 'owner'; ownerId: string };

function addPhone(id: string, ownerId: string, pairedAt: number) {
  db.prepare('INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES (?, ?, ?, ?)').run(id, ownerId, id, pairedAt);
}

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  prepareSchema(db);
  const ana = saveOwner(db, person('Ana', '+5511900000001'), person('Caio', CONTACT), 1);
  const bia = saveOwner(db, person('Bia', '+5511900000003'), person('Caio', CONTACT), 1);
  const leo = saveOwner(db, person('Leo', '+5511900000004'), person('Rui', '+5511900000005'), 1);
  owner = { role: 'owner', ownerId: ana };
  addPhone('ana-old', ana, 10);
  addPhone('ana-new', ana, 20);
  addPhone('bia', bia, 15);
  addPhone('leo', leo, 30);
});
// Node crashes when a test worker stops with a database open.
afterEach(() => db.close());

const stored = () => db.prepare('SELECT phone_id, command, role, name, given_at FROM commands ORDER BY id').all().map(row => ({ ...row }));

describe('phonesOf', () => {
  it('lists the phones of an owner, or of every owner who chose the contact, newest first', () => {
    expect(phonesOf(db, owner).map(phone => phone.phoneId)).toEqual(['ana-new', 'ana-old']);
    expect(phonesOf(db, contact).map(phone => `${phone.phoneId} ${phone.ownerName}`)).toEqual(['ana-new Ana', 'bia Bia', 'ana-old Ana']);
  });

  it('keeps apart the two roles of a number that is one owner and the contact of another', () => {
    const rui = saveOwner(db, person('Rui', '+5511900000005'), person('Ana', '+5511900000001'), 1);
    addPhone('rui', rui, 40);
    const asContact = { role: 'contact', phone: '+5511900000001' } as const;
    expect(phonesOf(db, owner).map(phone => phone.phoneId)).toEqual(['ana-new', 'ana-old']);
    expect(phonesOf(db, asContact).map(phone => phone.phoneId)).toEqual(['rui']);
    expect(() => giveCommand(db, asContact, { phoneId: 'ana-new', command: 'stop' }, 1)).toThrow(refusal(403, 'Phone is not one of this person'));
  });

  it('shows the newest command and when the phone got it', () => {
    const phone = { phoneId: 'ana-new', ownerName: 'Ana', pairedAt: 20 };
    expect(phonesOf(db, owner)[0]).toEqual({ ...phone, command: null, givenAt: null, receivedAt: null });
    giveCommand(db, owner, { phoneId: 'ana-new', command: 'stolen' }, 100);
    giveCommand(db, contact, { phoneId: 'ana-new', command: 'stop' }, 200);
    expect(phonesOf(db, owner)[0]).toEqual({ ...phone, command: 'stop', givenAt: 200, receivedAt: null });
    noteReceived(db, 'ana-new', 1, 250);
    expect(phonesOf(db, owner)[0]).toMatchObject({ receivedAt: null });
    noteReceived(db, 'ana-new', 2, 300);
    noteReceived(db, 'ana-new', 2, 400);
    expect(phonesOf(db, owner)[0]).toMatchObject({ receivedAt: 300 });
    expect(phonesOf(db, owner)[1]).toMatchObject({ command: null });
  });
});

describe('giveCommand', () => {
  it('keeps who gave each command', () => {
    giveCommand(db, owner, { phoneId: 'ana-new', command: 'stolen' }, 100);
    giveCommand(db, contact, { phoneId: 'bia', command: 'stolen' }, 200);
    giveCommand(db, contact, { phoneId: 'bia', command: 'stop' }, 300);
    saveOwner(db, person('Bia', '+5511900000003'), person('Outro', CONTACT), 2);
    expect(stored()).toEqual([
      { phone_id: 'ana-new', command: 'stolen', role: 'owner', name: 'Ana', given_at: 100 },
      { phone_id: 'bia', command: 'stolen', role: 'contact', name: 'Caio', given_at: 200 },
      { phone_id: 'bia', command: 'stop', role: 'contact', name: 'Caio', given_at: 300 }
    ]);
  });

  it('lets an owner stop only when confirmed, with or without a contact', () => {
    for (const trusted of [person('Caio', CONTACT), null]) {
      saveOwner(db, person('Ana', '+5511900000001'), trusted, 1);
      db.exec('DELETE FROM commands');
      expect(() => giveCommand(db, owner, { phoneId: 'ana-new', command: 'stop' }, 100)).toThrow(refusal(403, 'An owner stops with the password and an emailed code'));
      expect(stored()).toEqual([]);
      giveCommand(db, owner, { phoneId: 'ana-new', command: 'stop', isConfirmed: true }, 100);
      expect(stored()).toMatchObject([{ phone_id: 'ana-new', command: 'stop', role: 'owner' }]);
    }
  });

  it.each(['leo', 'none', ''])('refuses the phone %j, which is not theirs', phoneId => {
    for (const giver of [owner, contact]) expect(() => giveCommand(db, giver, { phoneId, command: 'stolen' }, 100)).toThrow(refusal(403, 'Phone is not one of this person'));
    expect(stored()).toEqual([]);
  });
});

it('lets an owner ask to stop only with an email that gets the code', () => {
  const ask = () => stopperOf(db, owner.ownerId);
  expect(ask()).toEqual({ phone: '+5511900000001', canStop: false });
  saveOtherEmails(db, owner.ownerId, ['other@example.com']);
  expect(ask()).toEqual({ phone: '+5511900000001', canStop: true });
});

describe('readAfter', () => {
  it.each([['after=0', 0], ['after=12', 12], ['after=999999999999999', 999999999999999]])('reads %s', (query, expected) => {
    expect(readAfter(new URLSearchParams(query))).toBe(expected);
  });

  it.each(['', 'after=', 'after=-1', 'after=01', 'after=1x', 'after=x1', 'after=1.5', 'after=1000000000000000'])('refuses %j', query => {
    expect(() => readAfter(new URLSearchParams(query))).toThrow(refusal(400, 'Last command id is not valid'));
  });
});

describe('noteReceived', () => {
  it('refuses the id of a command another phone got, or of none', () => {
    giveCommand(db, contact, { phoneId: 'bia', command: 'stolen' }, 100);
    for (const after of [1, 2]) expect(() => noteReceived(db, 'ana-new', after, 200)).toThrow(refusal(400, 'Last command id is not one of this phone'));
    expect(phonesOf(db, contact)[1]).toMatchObject({ phoneId: 'bia', receivedAt: null });
  });

  it('notes nothing for a phone that has no command yet', () => {
    giveCommand(db, owner, { phoneId: 'ana-new', command: 'stolen' }, 100);
    noteReceived(db, 'ana-new', 0, 200);
    expect(phonesOf(db, owner)[0]).toMatchObject({ receivedAt: null });
  });
});

describe('nextCommand', () => {
  it('gives the newest command at once, also again when its answer was lost', async () => {
    giveCommand(db, contact, { phoneId: 'bia', command: 'stolen' }, 100);
    giveCommand(db, contact, { phoneId: 'bia', command: 'stop' }, 200);
    for (const after of [0, 1, 0]) expect(await nextCommand(db, 'bia', after, never)).toEqual({ commandId: 2, command: 'stop', givenAt: 200 });
  });

  it('wakes every request of the phone when a command comes, and no other phone', async () => {
    const end = new AbortController();
    const waiting = [nextCommand(db, 'bia', 0, never), nextCommand(db, 'bia', 0, never)];
    const other = nextCommand(db, 'leo', 0, end.signal);
    giveCommand(db, contact, { phoneId: 'bia', command: 'stolen' }, 100);
    const command = { commandId: 1, command: 'stolen', givenAt: 100 };
    expect(await Promise.all(waiting)).toEqual([command, command]);
    expect(await Promise.race([other, setImmediate('still waiting')])).toBe('still waiting');
    end.abort();
    expect(await other).toBeNull();
  });

  it('gives nothing when the wait ends first, or had ended before', async () => {
    giveCommand(db, contact, { phoneId: 'bia', command: 'stolen' }, 100);
    expect(await nextCommand(db, 'bia', 1, AbortSignal.timeout(5))).toBeNull();
    expect(await nextCommand(db, 'bia', 1, AbortSignal.abort())).toBeNull();
  });

  it('passes on an error that is not the end of the wait', async () => {
    await expect(nextCommand(db, 'bia', 0, {} as AbortSignal)).rejects.toThrow('signal');
  });
});
