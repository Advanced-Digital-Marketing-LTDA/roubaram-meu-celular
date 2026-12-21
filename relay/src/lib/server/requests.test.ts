import { generateKeyPairSync, sign } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareSchema } from './database';
import { carryOut, readJson, takeNumber, type SignedRequest } from './requests';
import { requestText } from './signatures';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const URL_ = 'http://localhost/api/v1/example?x=1';
let db: DatabaseSync;

function addPhone(id: string) {
  const key = id === 'p1' ? publicKey : generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
  db.prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES (?, 'o1', ?, 1)").run(id, key.export({ type: 'spki', format: 'der' }).toString('base64'));
}

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  prepareSchema(db);
  db.exec("INSERT INTO owners (id, name, phone, email, created_at) VALUES ('o1', 'A', '+1', 'a@b.co', 1)");
  addPhone('p1');
  addPhone('p2');
});
// Node crashes when a test worker stops with a database open.
afterEach(() => db.close());

function signedRequest(number: string, { phoneId = 'p1', sent = '{"a":1}', url = URL_, method = 'PUT', drop = '' } = {}) {
  const body = '{"a":1}';
  const text = requestText({ method: 'PUT', path: '/api/v1/example?x=1', phoneId: 'p1', number, body: Buffer.from(body) });
  const headers = new Headers({ 'x-rmc-phone': phoneId, 'x-rmc-number': number, 'x-rmc-signature': sign('sha256', Buffer.from(text), privateKey).toString('base64') });
  headers.delete(drop || 'none');
  return new Request(url, { method, headers, body: sent });
}

const readSigned = (from: DatabaseSync, request: Request) => carryOut(from, request, signed => signed);

const refusal = (status: number, message: string) => expect.objectContaining({ status, body: expect.objectContaining({ message }) });

describe('takeNumber', () => {
  it('takes each number once, in any order inside the window', async () => {
    await fc.assert(fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 1000 }), { minLength: 1 }), numbers => {
      db.exec("DELETE FROM request_numbers; UPDATE phones SET highest_number = 0");
      for (const number of numbers) expect(takeNumber(db, 'p1', number)).toBe('taken');
      for (const number of numbers) expect(takeNumber(db, 'p1', number)).toBe('repeated');
    }));
  });

  it('refuses a number 1,000 or more below the highest', () => {
    expect(takeNumber(db, 'p1', 5000)).toBe('taken');
    expect(takeNumber(db, 'p1', 4000)).toBe('too old');
    expect(takeNumber(db, 'p1', 4001)).toBe('taken');
    expect(takeNumber(db, 'p1', 4001)).toBe('repeated');
    expect(takeNumber(db, 'p1', 5001)).toBe('taken');
    expect(takeNumber(db, 'p1', 4001)).toBe('too old');
  });

  it('keeps only the numbers inside the window', () => {
    for (const number of [1, 2, 1001]) takeNumber(db, 'p1', number);
    expect(db.prepare('SELECT number FROM request_numbers ORDER BY number').all().map(row => row.number)).toEqual([2, 1001]);
  });

  it('counts each phone apart', () => {
    takeNumber(db, 'p1', 1);
    takeNumber(db, 'p2', 1);
    expect(takeNumber(db, 'p2', 9000)).toBe('taken');
    expect(takeNumber(db, 'p1', 2)).toBe('taken');
    expect(takeNumber(db, 'p1', 1)).toBe('repeated');
  });
});

describe('carryOut', () => {
  it('gives the phone, its owner and the body of a signed request', async () => {
    const signed = await readSigned(db, signedRequest('1'));
    expect({ ...signed, body: Buffer.from(signed.body).toString() }).toEqual({ phoneId: 'p1', ownerId: 'o1', number: 1, body: '{"a":1}' });
  });

  it.each(['x-rmc-phone', 'x-rmc-number', 'x-rmc-signature'])('refuses a request without %s', async drop => {
    await expect(readSigned(db, signedRequest('1', { drop }))).rejects.toEqual(refusal(401, 'Request is not signed'));
  });

  it.each(['0', '01', '-1', '1.5', '1e3', 'x1', '1x', '9007199254740992', '1'.repeat(30)])('refuses the request number %s', async number => {
    await expect(readSigned(db, signedRequest(number))).rejects.toEqual(refusal(400, 'Request number is not valid'));
  });

  it('takes the largest number JavaScript counts exactly', async () => {
    await expect(readSigned(db, signedRequest('9007199254740991'))).resolves.toMatchObject({ phoneId: 'p1' });
  });

  it('refuses a phone that is not paired', async () => {
    await expect(readSigned(db, signedRequest('1', { phoneId: 'p3' }))).rejects.toEqual(refusal(401, 'Phone is not paired'));
  });

  it('fails loudly when the stored key is damaged', async () => {
    db.exec("UPDATE phones SET public_key = 'AAAA' WHERE id = 'p1'");
    await expect(readSigned(db, signedRequest('1'))).rejects.toThrow(/^The stored key of phone p1 cannot be read: Error: \S/);
  });

  it.each([
    ['another phone', { phoneId: 'p2' }],
    ['another body', { sent: '{"a":2}' }],
    ['another path', { url: 'http://localhost/api/v1/other?x=1' }],
    ['another query', { url: 'http://localhost/api/v1/example?x=2' }],
    ['another method', { method: 'POST' }]
  ])('refuses a signature used for %s, and leaves the number free', async (_, change) => {
    await expect(readSigned(db, signedRequest('1', change))).rejects.toEqual(refusal(401, 'Signature does not match'));
    await expect(readSigned(db, signedRequest('1'))).resolves.toMatchObject({ phoneId: 'p1' });
  });

  it('refuses the same request sent twice', async () => {
    await readSigned(db, signedRequest('1'));
    await expect(readSigned(db, signedRequest('1'))).rejects.toEqual(refusal(409, 'Request number was repeated'));
  });

  it('refuses a request far behind the newest one', async () => {
    await readSigned(db, signedRequest('2000'));
    await expect(readSigned(db, signedRequest('1000'))).rejects.toEqual(refusal(409, 'Request number was too old'));
  });
});

describe('carryOut, with work that changes records', () => {
  const rename = (signed: SignedRequest) => db.prepare('UPDATE owners SET name = ? WHERE id = ?').run('New', signed.ownerId);
  const ownerName = () => db.prepare("SELECT name FROM owners WHERE id = 'o1'").get()?.name;

  it('does not start the work of a refused request', async () => {
    await expect(carryOut(db, signedRequest('1', { phoneId: 'p2' }), rename)).rejects.toEqual(refusal(401, 'Signature does not match'));
    await readSigned(db, signedRequest('2'));
    await expect(carryOut(db, signedRequest('2'), rename)).rejects.toEqual(refusal(409, 'Request number was repeated'));
    expect(ownerName()).toBe('A');
  });

  it('keeps neither the change nor the number when the work fails, so the phone can send it again', async () => {
    const problem = new Error('disk is full');
    await expect(carryOut(db, signedRequest('1'), signed => { rename(signed); throw problem; })).rejects.toBe(problem);
    expect(ownerName()).toBe('A');
    await carryOut(db, signedRequest('1'), rename);
    expect(ownerName()).toBe('New');
  });
});

describe('readJson', () => {
  it('reads any JSON value', async () => {
    await fc.assert(fc.property(fc.jsonValue(), value => {
      const text = JSON.stringify(value);
      expect(readJson(Buffer.from(text))).toEqual(JSON.parse(text));
    }));
  });

  it.each([['broken JSON', Buffer.from('{')], ['bytes that are not UTF-8', Buffer.from([0x22, 0xff, 0x22])]])('refuses %s', (_, body) => {
    expect(() => readJson(body)).toThrow(refusal(400, 'Body is not JSON'));
  });
});
