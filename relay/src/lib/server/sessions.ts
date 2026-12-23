import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './database.js';
import { sha256Hex } from './signatures.js';

export const SESSION_SECONDS = 12 * 60 * 60;

/** Who signed in. A contact is known by the number that got the code, so changing the contact on /parear shuts the old one out. */
export type Person = { role: 'owner'; ownerId: string } | { role: 'contact'; phone: string };

/** Starts a session and gives its token. Only the token's hash is stored. */
export function startSession(db: DatabaseSync, person: Person, now: number): string {
  const token = randomBytes(32).toString('base64url');
  const [ownerId, phone] = person.role === 'owner' ? [person.ownerId, null] : [null, person.phone];
  inTransaction(db, () => {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    db.prepare('INSERT INTO sessions (token_hash, owner_id, contact_phone, expires_at) VALUES (?, ?, ?, ?)').run(sha256Hex(token), ownerId, phone, now + SESSION_SECONDS * 1000);
  });
  return token;
}

/** Who holds a session token, or null if it is unknown, has expired, or is of a number that is no longer a contact's. */
export function personWith(db: DatabaseSync, token: string | undefined, now: number): Person | null {
  if (token === undefined) return null;
  const session = db
    .prepare('SELECT owner_id, contact_phone FROM sessions WHERE token_hash = ? AND expires_at > ? AND (owner_id IS NOT NULL OR contact_phone IN (SELECT phone FROM contacts))')
    .get(sha256Hex(token), now) as { owner_id: string; contact_phone: null } | { owner_id: null; contact_phone: string } | undefined;
  if (session === undefined) return null;
  return session.owner_id === null ? { role: 'contact', phone: session.contact_phone } : { role: 'owner', ownerId: session.owner_id };
}

export function endSession(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(token));
}

/** Signs an owner out everywhere. */
export function endSessionsOf(db: DatabaseSync, ownerId: string): void {
  db.prepare('DELETE FROM sessions WHERE owner_id = ?').run(ownerId);
}
