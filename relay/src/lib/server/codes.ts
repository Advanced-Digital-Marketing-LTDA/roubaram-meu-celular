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
/** Codes an hour. The first limit counts one network apart, so a stranger needs 4 networks to use up the contact's codes. */
const PER_HOUR = { forNumberFromNetwork: 5, forNumber: 20, fromNetwork: 30 };

/** The limit after which a visitor only has to wait a minute. */
export const IN_A_MINUTE = 'in a minute';

export interface NewCode {
  id: string;
  /** The code to send, or null if the number is no trusted contact's. */
  code: string | null;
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
        `SELECT count(*) FILTER (WHERE phone = :phone AND network = :network) AS forNumberFromNetwork,
           count(*) FILTER (WHERE phone = :phone) AS forNumber, count(*) FILTER (WHERE network = :network) AS fromNetwork,
           count(*) FILTER (WHERE phone = :phone AND network = :network AND sent_at > :minuteAgo) AS inMinute
         FROM sign_in_codes`
      )
      .get({ phone, network, minuteAgo: now - MINUTE }) as typeof PER_HOUR & { inMinute: number };
    const reached = limitReached([
      { made: made.forNumber, allowed: PER_HOUR.forNumber, where: 'for this number from all networks' },
      { made: made.forNumberFromNetwork, allowed: PER_HOUR.forNumberFromNetwork, where: 'for this number from this network' },
      { made: made.fromNetwork, allowed: PER_HOUR.fromNetwork, where: 'from this network' },
      { made: made.inMinute, allowed: 1, where: IN_A_MINUTE }
    ]);
    if (reached !== null) return reached;
    const id = crypto.randomUUID();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    db.prepare('INSERT INTO sign_in_codes (id, phone, network, code_hash, sent_at, tries_left) VALUES (?, ?, ?, ?, ?, ?)').run(id, phone, network, sha256Hex(`${id}:${code}`), now, TRIES);
    const isContact = db.prepare('SELECT 1 FROM contacts WHERE phone = ?').get(phone) !== undefined;
    return { id, code: isContact ? code : null };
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
