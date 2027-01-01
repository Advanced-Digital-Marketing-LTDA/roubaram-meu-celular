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
/** Codes an hour. The first limit counts one network apart, so a stranger needs 4 networks to use up someone's codes. */
const PER_HOUR = { forNumberFromNetwork: 5, forNumber: 20, fromNetwork: 30 };

/** The limit after which a visitor only has to wait a minute. */
export const IN_A_MINUTE = 'in a minute';

/** What a code does: it signs a contact or an owner in, or confirms that an owner wants to stop. It does nothing else. */
export type Purpose = Person['role'] | 'stop';

export interface NewCode {
  id: string;
  code: string;
  /** The emails to send the code to. None if the number belongs to nobody who gets such a code. */
  to: string[];
}

/** Where a code goes. An owner's main email is never among them, because whoever holds the stolen phone can read it. */
function emailsFor(db: DatabaseSync, phone: string, purpose: Purpose): string[] {
  const query =
    purpose === 'contact'
      ? 'SELECT email FROM contacts WHERE phone = ? ORDER BY updated_at DESC LIMIT 1'
      : 'SELECT owner_other_emails.email FROM owner_other_emails JOIN owners ON owners.id = owner_id WHERE phone = ?';
  return db.prepare(query).all(phone).map(row => String(row.email));
}

/**
 * Makes a code for a number, or gives the limit that was reached. Every number is counted,
 * also one that belongs to nobody, so the answer does not show who is an owner or a contact.
 */
export function newCode(db: DatabaseSync, { phone, purpose }: { phone: string; purpose: Purpose }, { network, now }: Visit): NewCode | TooMany {
  return inTransaction(db, () => {
    db.prepare('DELETE FROM sign_in_codes WHERE sent_at <= ?').run(now - HOUR);
    const made = db
      .prepare(
        `SELECT count(*) FILTER (WHERE phone = :phone AND network = :network) AS forNumberFromNetwork,
           count(*) FILTER (WHERE phone = :phone) AS forNumber, count(*) FILTER (WHERE network = :network) AS fromNetwork,
           count(*) FILTER (WHERE phone = :phone AND network = :network AND purpose = :purpose AND sent_at > :minuteAgo) AS inMinute
         FROM sign_in_codes`
      )
      .get({ phone, network, purpose, minuteAgo: now - MINUTE }) as typeof PER_HOUR & { inMinute: number };
    const reached = limitReached([
      { made: made.forNumber, allowed: PER_HOUR.forNumber, where: 'for this number from all networks' },
      { made: made.forNumberFromNetwork, allowed: PER_HOUR.forNumberFromNetwork, where: 'for this number from this network' },
      { made: made.fromNetwork, allowed: PER_HOUR.fromNetwork, where: 'from this network' },
      { made: made.inMinute, allowed: 1, where: IN_A_MINUTE }
    ]);
    if (reached !== null) return reached;
    const id = crypto.randomUUID();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    db.prepare('INSERT INTO sign_in_codes (id, phone, network, code_hash, sent_at, tries_left, purpose) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, phone, network, sha256Hex(`${id}:${code}`), now, TRIES, purpose);
    return { id, code, to: emailsFor(db, phone, purpose) };
  });
}

/** Forgets a code that could not be sent, so another can be asked for at once. */
export function dropCode(db: DatabaseSync, id: string): void {
  db.prepare('DELETE FROM sign_in_codes WHERE id = ?').run(id);
}

/** Checks a code against the request and the purpose it was sent for, and gives the number it was for. Each check uses up a try, and the right code works once. */
export function takeCode(db: DatabaseSync, { id, code, purpose }: { id: string; code: string; purpose: Purpose }, now: number): string | null {
  return inTransaction(db, () => {
    const sent = db
      .prepare('UPDATE sign_in_codes SET tries_left = tries_left - 1 WHERE id = ? AND purpose = ? AND tries_left > 0 AND sent_at > ? RETURNING phone, code_hash')
      .get(id, purpose, now - LIFETIME_MS) as { phone: string; code_hash: string } | undefined;
    if (sent === undefined || sent.code_hash !== sha256Hex(`${id}:${code}`)) return null;
    db.prepare('UPDATE sign_in_codes SET tries_left = 0 WHERE id = ?').run(id);
    return sent.phone;
  });
}

/** Who a sign-in code belongs to, or null if it is wrong. */
export function personWithCode(db: DatabaseSync, { id, code, role }: { id: string; code: string; role: Person['role'] }, now: number): Person | null {
  const phone = takeCode(db, { id, code, purpose: role }, now);
  // A number without an owner gets a code too, but it is sent to nobody.
  const owner = role === 'owner' ? (db.prepare('SELECT id FROM owners WHERE phone = ?').get(phone) as { id: string } | undefined) : undefined;
  if (owner !== undefined) return { role: 'owner', ownerId: owner.id };
  return role === 'contact' && phone !== null ? { role, phone } : null;
}
