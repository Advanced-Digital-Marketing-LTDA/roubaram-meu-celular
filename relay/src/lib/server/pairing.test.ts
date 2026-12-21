import { generateKeyPairSync, sign } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareSchema } from './database';
import { newPairingCode, pairPhone } from './pairing';
import { pairingText } from './signatures';

const NOW = 1_800_000_000_000;
const TEN_MINUTES = 600_000;
let db: DatabaseSync;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  prepareSchema(db);
  db.exec("INSERT INTO owners (id, name, phone, email, created_at) VALUES ('o1', 'A', '+1', 'a@b.co', 1), ('o2', 'B', '+2', 'b@b.co', 1)");
});
// Node crashes when a test worker stops with a database open.
afterEach(() => db.close());

function newPhone() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  return { key, request: (code: string) => ({ code, publicKey: key, signature: sign('sha256', Buffer.from(pairingText(code, key)), privateKey).toString('base64') }) };
}

const refusal = (status: number, message: unknown) => expect.objectContaining({ status, body: expect.objectContaining({ message }) });
const phones = () => db.prepare('SELECT id, owner_id, public_key, paired_at, highest_number FROM phones').all().map(row => ({ ...row }));
const codes = () => db.prepare('SELECT count(*) AS count FROM pairing_codes').get()?.count;

describe('pairing', () => {
  it('pairs a phone to the owner of the code', () => {
    const phone = newPhone();
    newPairingCode(db, 'o1', NOW);
    const id = pairPhone(db, phone.request(newPairingCode(db, 'o2', NOW)), NOW + 5);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(phones()).toEqual([{ id, owner_id: 'o2', public_key: phone.key, paired_at: NOW + 5, highest_number: 0 }]);
  });

  it('makes a new 256-bit code each time and stores none of them', () => {
    const first = newPairingCode(db, 'o1', NOW);
    const second = newPairingCode(db, 'o2', NOW);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
    const stored = db.prepare('SELECT code_hash FROM pairing_codes').all().map(row => String(row.code_hash));
    expect(stored).toHaveLength(2);
    expect(stored).not.toContain(first);
    expect(stored).not.toContain(second);
  });

  it('pairs only the first phone that uses a code', () => {
    const code = newPairingCode(db, 'o1', NOW);
    pairPhone(db, newPhone().request(code), NOW);
    expect(() => pairPhone(db, newPhone().request(code), NOW)).toThrow(refusal(403, 'Pairing code is not valid'));
    expect(phones()).toHaveLength(1);
  });

  it('takes a code until just before 10 minutes have passed', () => {
    const code = newPairingCode(db, 'o1', NOW);
    expect(() => pairPhone(db, newPhone().request(code), NOW + TEN_MINUTES)).toThrow(refusal(403, 'Pairing code is not valid'));
    expect(() => pairPhone(db, newPhone().request(code), NOW + TEN_MINUTES - 1)).not.toThrow();
  });

  it('replaces the earlier code of the same owner and clears expired ones', () => {
    const earlier = newPairingCode(db, 'o1', NOW);
    newPairingCode(db, 'o1', NOW);
    expect(() => pairPhone(db, newPhone().request(earlier), NOW)).toThrow(refusal(403, 'Pairing code is not valid'));
    newPairingCode(db, 'o2', NOW + TEN_MINUTES - 1);
    expect(codes()).toBe(2);
    newPairingCode(db, 'o2', NOW + TEN_MINUTES);
    expect(codes()).toBe(1);
  });

  it('refuses a phone that is paired already, and leaves the code for another', () => {
    const phone = newPhone();
    pairPhone(db, phone.request(newPairingCode(db, 'o1', NOW)), NOW);
    const code = newPairingCode(db, 'o1', NOW);
    expect(() => pairPhone(db, phone.request(code), NOW)).toThrow(refusal(409, 'Phone is paired already'));
    expect(() => pairPhone(db, newPhone().request(code), NOW)).not.toThrow();
  });

  it('refuses a key it cannot use and a signature by another key, and leaves the code for the real phone', () => {
    const code = newPairingCode(db, 'o1', NOW);
    const phone = newPhone();
    expect(() => pairPhone(db, { ...phone.request(code), publicKey: 'AAAA' }, NOW)).toThrow(refusal(400, expect.stringMatching(/^Public key is not a P-256 key: Error: \S/)));
    expect(() => pairPhone(db, { ...phone.request(code), signature: newPhone().request(code).signature }, NOW)).toThrow(refusal(401, 'Signature does not match'));
    expect(() => pairPhone(db, phone.request(code), NOW)).not.toThrow();
  });

  it.each([null, undefined, 'text', 5, {}, { code: 1, publicKey: 'a', signature: 'a' }, { code: 'a', publicKey: 1, signature: 'a' }, { code: 'a', publicKey: 'a', signature: 1 }])('refuses the request %j', input => {
    expect(() => pairPhone(db, input, NOW)).toThrow(refusal(400, 'Pairing request is not valid'));
  });
});
