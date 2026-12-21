import { randomBytes, type KeyObject } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './database.js';
import { refuse } from './refusals.js';
import { isSignedBy, pairingText, readPublicKey, sha256Hex } from './signatures.js';

const CODE_LIFETIME_MS = 10 * 60 * 1000;

/** Makes the one-use code that goes into an owner's QR code, in place of any earlier one. Only its hash is stored. */
export function newPairingCode(db: DatabaseSync, ownerId: string, now: number): string {
  const code = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM pairing_codes WHERE owner_id = ? OR expires_at <= ?').run(ownerId, now);
  db.prepare('INSERT INTO pairing_codes (code_hash, owner_id, expires_at) VALUES (?, ?, ?)').run(sha256Hex(code), ownerId, now + CODE_LIFETIME_MS);
  return code;
}

function readPhoneKey(publicKey: string): KeyObject {
  try {
    return readPublicKey(publicKey);
  } catch (error) {
    return refuse(400, `Public key is not a P-256 key: ${error}`);
  }
}

/** Pairs the phone that scanned a QR code and gives its new id. The code is used up only when the phone is paired. */
export function pairPhone(db: DatabaseSync, input: unknown, now: number): string {
  const { code, publicKey, signature }: Record<string, unknown> = Object(input);
  if (typeof code !== 'string' || typeof publicKey !== 'string' || typeof signature !== 'string') return refuse(400, 'Pairing request is not valid');
  const key = readPhoneKey(publicKey);
  if (!isSignedBy(key, pairingText(code, publicKey), signature)) return refuse(401, 'Signature does not match');

  return inTransaction(db, () => {
    const used = db.prepare('DELETE FROM pairing_codes WHERE code_hash = ? AND expires_at > ? RETURNING owner_id').get(sha256Hex(code), now) as { owner_id: string } | undefined;
    if (used === undefined) return refuse(403, 'Pairing code is not valid');
    const id = crypto.randomUUID();
    const added = db.prepare('INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES (?, ?, ?, ?) ON CONFLICT (public_key) DO NOTHING').run(id, used.owner_id, publicKey, now);
    if (added.changes === 0) return refuse(409, 'Phone is paired already');
    return id;
  });
}
