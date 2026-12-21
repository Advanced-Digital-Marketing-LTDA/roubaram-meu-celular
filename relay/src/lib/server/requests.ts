import type { KeyObject } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './database.js';
import { refuse } from './refusals.js';
import { isSignedBy, readPublicKey, requestText } from './signatures.js';

/** How far behind the highest number a late request may be. */
const WINDOW = 1000;

export interface SignedRequest {
  phoneId: string;
  ownerId: string;
  number: number;
  body: Uint8Array;
}

/**
 * Uses up a phone's request number, so the same request cannot be carried out twice. The phone's clock takes no part,
 * because a thief can change it. Call it inside a transaction.
 */
export function takeNumber(db: DatabaseSync, phoneId: string, number: number): 'taken' | 'repeated' | 'too old' {
  const { highest } = db.prepare('SELECT highest_number AS highest FROM phones WHERE id = ?').get(phoneId) as { highest: number };
  if (number <= highest - WINDOW) return 'too old';
  const added = db.prepare('INSERT INTO request_numbers (phone_id, number) VALUES (?, ?) ON CONFLICT DO NOTHING').run(phoneId, number);
  if (added.changes === 0) return 'repeated';
  const newest = Math.max(highest, number);
  db.prepare('UPDATE phones SET highest_number = ? WHERE id = ?').run(newest, phoneId);
  db.prepare('DELETE FROM request_numbers WHERE phone_id = ? AND number <= ?').run(phoneId, newest - WINDOW);
  return 'taken';
}

function readStoredKey(phoneId: string, publicKey: string): KeyObject {
  try {
    return readPublicKey(publicKey);
  } catch (error) {
    throw new Error(`The stored key of phone ${phoneId} cannot be read: ${error}`);
  }
}

/** Checks that a paired phone signed the request, and refuses any other request. */
async function readSigned(db: DatabaseSync, request: Request): Promise<SignedRequest> {
  const phoneId = request.headers.get('x-rmc-phone');
  const number = request.headers.get('x-rmc-number');
  const signature = request.headers.get('x-rmc-signature');
  if (phoneId === null || number === null || signature === null) return refuse(401, 'Request is not signed');
  if (!/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(Number(number))) return refuse(400, 'Request number is not valid');

  const phone = db.prepare('SELECT owner_id, public_key FROM phones WHERE id = ?').get(phoneId) as { owner_id: string; public_key: string } | undefined;
  if (phone === undefined) return refuse(401, 'Phone is not paired');
  const key = readStoredKey(phoneId, phone.public_key);

  const { pathname, search } = new URL(request.url);
  const body = new Uint8Array(await request.arrayBuffer());
  if (!isSignedBy(key, requestText({ method: request.method, path: pathname + search, phoneId, number, body }), signature)) {
    return refuse(401, 'Signature does not match');
  }
  return { phoneId, ownerId: phone.owner_id, number: Number(number), body };
}

/**
 * Carries out a signed request once. The request number and the work's changes are kept together, or neither is: a request
 * whose work failed can be sent again, and one refused as repeated was carried out before.
 */
export async function carryOut<T>(db: DatabaseSync, request: Request, work: (signed: SignedRequest) => T): Promise<T> {
  const signed = await readSigned(db, request);
  return inTransaction(db, () => {
    const outcome = takeNumber(db, signed.phoneId, signed.number);
    if (outcome !== 'taken') return refuse(409, `Request number was ${outcome}`);
    return work(signed);
  });
}

export function readJson(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return refuse(400, 'Body is not JSON');
  }
}
