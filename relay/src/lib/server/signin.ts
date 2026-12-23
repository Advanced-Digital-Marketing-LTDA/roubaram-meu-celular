import { randomBytes, randomInt } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './database.js';
import { isPassword, matchesPassword } from './passwords.js';
import { sha256Hex } from './signatures.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const CODE_LIFETIME_MS = 10 * MINUTE;
const CODE_TRIES = 5;
const CODES_PER_HOUR = 5;
const PASSWORD_WINDOW_MS = 15 * MINUTE;
const PASSWORD_TRIES = 10;
export const SESSION_SECONDS = 12 * 60 * 60;

/** Who signed in. A contact is known by the number that got the code, so changing the contact on /parear shuts the old one out. */
export type Person = { role: 'owner'; ownerId: string } | { role: 'contact'; phone: string };

/** Sets an owner's password, and signs the owner out everywhere. Call it inside a transaction. */
export function savePassword(db: DatabaseSync, ownerId: string, hash: string): void {
  db.prepare('INSERT INTO owner_passwords (owner_id, hash) VALUES (?, ?) ON CONFLICT (owner_id) DO UPDATE SET hash = excluded.hash').run(ownerId, hash);
  db.prepare('DELETE FROM sessions WHERE owner_id = ?').run(ownerId);
}

const count = (db: DatabaseSync, sql: string, ...values: (string | number)[]) => (db.prepare(sql).get(...values) as { n: number }).n;

/**
 * Checks an owner's number and password. Each try is counted before the slow check, so many at once cannot pass the limit,
 * and numbers that belong to no owner are treated alike, so the answer does not show who is one.
 */
export async function ownerWith(db: DatabaseSync, phone: string, password: unknown, now: number): Promise<Person | 'wrong' | 'too many'> {
  const id = crypto.randomUUID();
  const allowed = inTransaction(db, () => {
    db.prepare('DELETE FROM password_tries WHERE tried_at <= ?').run(now - PASSWORD_WINDOW_MS);
    if (count(db, 'SELECT count(*) AS n FROM password_tries WHERE phone = ?', phone) >= PASSWORD_TRIES) return false;
    db.prepare('INSERT INTO password_tries (id, phone, tried_at) VALUES (?, ?, ?)').run(id, phone, now);
    return true;
  });
  if (!allowed) return 'too many';
  const read = () => db.prepare('SELECT id, hash FROM owners JOIN owner_passwords ON owner_id = id WHERE phone = ?').get(phone) as { id: string; hash: string } | undefined;
  const owner = read();
  if (!isPassword(password) || !(await matchesPassword(password, owner?.hash))) return 'wrong';
  // A password matches only if there is an owner. It can be set again during the slow check, and the old one must not sign in after that.
  if (read()!.hash !== owner!.hash) return 'wrong';
  db.prepare('DELETE FROM password_tries WHERE id = ?').run(id);
  return { role: 'owner', ownerId: owner!.id };
}

export interface NewCode {
  id: string;
  code: string;
  /** Whether the number is a trusted contact's. The code is sent only then. */
  isContact: boolean;
}

/**
 * Makes a sign-in code for a number, or gives null if it had one in the last minute or 5 in the last hour. Every number is
 * counted, also one that is no contact's, so the answer does not show who is a contact.
 */
export function newCode(db: DatabaseSync, phone: string, now: number): NewCode | null {
  return inTransaction(db, () => {
    db.prepare('DELETE FROM sign_in_codes WHERE sent_at <= ?').run(now - HOUR);
    const { n, last } = db.prepare('SELECT count(*) AS n, coalesce(max(sent_at), 0) AS last FROM sign_in_codes WHERE phone = ?').get(phone) as { n: number; last: number };
    if (n >= CODES_PER_HOUR || last > now - MINUTE) return null;
    const id = crypto.randomUUID();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    db.prepare('INSERT INTO sign_in_codes (id, phone, code_hash, sent_at, tries_left) VALUES (?, ?, ?, ?, ?)').run(id, phone, sha256Hex(`${id}:${code}`), now, CODE_TRIES);
    return { id, code, isContact: count(db, 'SELECT count(*) AS n FROM contacts WHERE phone = ?', phone) > 0 };
  });
}

/** Forgets a code that could not be sent, so the contact can ask again at once. */
export function dropCode(db: DatabaseSync, id: string): void {
  db.prepare('DELETE FROM sign_in_codes WHERE id = ?').run(id);
}

/** Checks a code against the request it was sent for. Each check uses up a try, and the right code works once. */
export function contactWith(db: DatabaseSync, id: string, code: string, now: number): Person | null {
  return inTransaction(db, () => {
    const sent = db
      .prepare('UPDATE sign_in_codes SET tries_left = tries_left - 1 WHERE id = ? AND tries_left > 0 AND sent_at > ? RETURNING phone, code_hash')
      .get(id, now - CODE_LIFETIME_MS) as { phone: string; code_hash: string } | undefined;
    if (sent === undefined || sent.code_hash !== sha256Hex(`${id}:${code}`)) return null;
    db.prepare('UPDATE sign_in_codes SET tries_left = 0 WHERE id = ?').run(id);
    return { role: 'contact', phone: sent.phone };
  });
}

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
    .get(sha256Hex(token), now) as { owner_id: string | null; contact_phone: string } | undefined;
  if (session === undefined) return null;
  return session.owner_id === null ? { role: 'contact', phone: session.contact_phone } : { role: 'owner', ownerId: session.owner_id };
}

export function endSession(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(token));
}
