import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './database.js';
import { limitReached, type TooMany, type Visit } from './network.js';
import { isPassword, matchesPassword } from './passwords.js';
import { endSessionsOf, type Person } from './sessions.js';

const WINDOW_MS = 15 * 60 * 1000;
/** Wrong passwords allowed within the window. The first limit counts one network apart, so a stranger cannot lock the owner out. */
const TRIES = { forNumberFromNetwork: 10, forNumber: 100, fromNetwork: 30 };

/** Sets an owner's password, and signs the owner out everywhere. Call it inside a transaction. */
export function savePassword(db: DatabaseSync, ownerId: string, hash: string): void {
  db.prepare('INSERT INTO owner_passwords (owner_id, hash) VALUES (?, ?) ON CONFLICT (owner_id) DO UPDATE SET hash = excluded.hash').run(ownerId, hash);
  endSessionsOf(db, ownerId);
}

/** Counts a try and gives its id, or gives the limit that was reached. */
function countTry(db: DatabaseSync, phone: string, { network, now }: Visit): { id: string } | TooMany {
  return inTransaction(db, () => {
    db.prepare('DELETE FROM password_tries WHERE tried_at <= ?').run(now - WINDOW_MS);
    const made = db
      .prepare(
        `SELECT count(*) FILTER (WHERE phone = :phone AND network = :network) AS forNumberFromNetwork,
           count(*) FILTER (WHERE phone = :phone) AS forNumber, count(*) FILTER (WHERE network = :network) AS fromNetwork
         FROM password_tries`
      )
      .get({ phone, network }) as typeof TRIES;
    const reached = limitReached([
      { made: made.forNumber, allowed: TRIES.forNumber, where: 'for this number from all networks' },
      { made: made.forNumberFromNetwork, allowed: TRIES.forNumberFromNetwork, where: 'for this number from this network' },
      { made: made.fromNetwork, allowed: TRIES.fromNetwork, where: 'from this network' }
    ]);
    if (reached !== null) return reached;
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO password_tries (id, phone, network, tried_at) VALUES (?, ?, ?, ?)').run(id, phone, network, now);
    return { id };
  });
}

/**
 * Checks an owner's number and password. Each try is counted before the slow check, so many at once cannot pass the limit,
 * and numbers that belong to no owner are treated alike, so the answer does not show who is one.
 */
export async function ownerWith(db: DatabaseSync, { phone, password }: { phone: string; password: unknown }, visit: Visit): Promise<Person | 'wrong' | TooMany> {
  const tried = countTry(db, phone, visit);
  if ('tooMany' in tried) return tried;
  const read = () => db.prepare('SELECT id, hash FROM owners JOIN owner_passwords ON owner_id = id WHERE phone = ?').get(phone) as { id: string; hash: string } | undefined;
  const owner = read();
  if (!isPassword(password) || !(await matchesPassword(password, owner?.hash))) return 'wrong';
  // A password matches only if there is an owner. It can be set again during the slow check, and the old one must not sign in after that.
  if (read()!.hash !== owner!.hash) return 'wrong';
  db.prepare('DELETE FROM password_tries WHERE id = ?').run(tried.id);
  return { role: 'owner', ownerId: owner!.id };
}
