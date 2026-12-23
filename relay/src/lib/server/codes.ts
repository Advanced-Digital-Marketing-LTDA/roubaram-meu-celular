import { randomInt } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './database.js';
import { limitReached, type TooMany, type Visit } from './network.js';
import type { Person } from './sessions.js';
import { sha256Hex } from './signatures.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const LIFETIME_MS = 10 * MINUTE;
const TRIES = 5;
/** Codes an hour for one number. The first limit counts one network apart, so a stranger cannot use up the contact's codes. */
const PER_HOUR = { fromNetwork: 5, total: 20 };

/** The limit after which a visitor only has to wait a minute. */
export const IN_A_MINUTE = 'in a minute';

export interface NewCode {
  id: string;
  code: string;
  /** Whether the number is a trusted contact's. The code is sent only then. */
  isContact: boolean;
}

/**
 * Makes a sign-in code for a number, or gives the limit that was reached. Every number is counted,
 * also one that is no contact's, so the answer does not show who is a contact.
 */
export function newCode(db: DatabaseSync, phone: string, { network, now }: Visit): NewCode | TooMany {
  return inTransaction(db, () => {
    db.prepare('DELETE FROM sign_in_codes WHERE sent_at <= ?').run(now - HOUR);
    const made = db
      .prepare(
        `SELECT count(*) AS total, count(*) FILTER (WHERE network = :network) AS fromNetwork,
           count(*) FILTER (WHERE network = :network AND sent_at > :minuteAgo) AS inMinute
         FROM sign_in_codes WHERE phone = :phone`
      )
      .get({ phone, network, minuteAgo: now - MINUTE }) as { total: number; fromNetwork: number; inMinute: number };
    const reached = limitReached([
      { made: made.total, allowed: PER_HOUR.total, where: 'for this number from all networks' },
      { made: made.fromNetwork, allowed: PER_HOUR.fromNetwork, where: 'for this number from this network' },
      { made: made.inMinute, allowed: 1, where: IN_A_MINUTE }
    ]);
    if (reached !== null) return reached;
    const id = crypto.randomUUID();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    db.prepare('INSERT INTO sign_in_codes (id, phone, network, code_hash, sent_at, tries_left) VALUES (?, ?, ?, ?, ?, ?)').run(id, phone, network, sha256Hex(`${id}:${code}`), now, TRIES);
    return { id, code, isContact: db.prepare('SELECT 1 FROM contacts WHERE phone = ?').get(phone) !== undefined };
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
      .get(id, now - LIFETIME_MS) as { phone: string; code_hash: string } | undefined;
    if (sent === undefined || sent.code_hash !== sha256Hex(`${id}:${code}`)) return null;
    db.prepare('UPDATE sign_in_codes SET tries_left = 0 WHERE id = ?').run(id);
    return { role: 'contact', phone: sent.phone };
  });
}
