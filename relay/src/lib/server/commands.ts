import { EventEmitter, once } from 'node:events';
import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './database.js';
import { refuse } from './refusals.js';
import type { Person } from './sessions.js';

export type Command = 'stolen' | 'stop';

/** A command as the phone gets it. */
export type GivenCommand = {
  commandId: number;
  command: Command;
  givenAt: number;
};

/** A phone as the page shows it, with its newest command. */
export type ListedPhone = {
  phoneId: string;
  ownerName: string;
  pairedAt: number;
  command: Command | null;
  givenAt: number | null;
  receivedAt: number | null;
};

/** Rings with a phone's id when it gets a command. Each waiting phone listens, so there is no limit on listeners. */
const bell = new EventEmitter().setMaxListeners(0);

/** The phones a person may give commands to: an owner's own, or those of every owner who chose this contact. */
export function phonesOf(db: DatabaseSync, person: Person): ListedPhone[] {
  const [column, value] = person.role === 'owner' ? ['owners.id', person.ownerId] : ['contacts.phone', person.phone];
  return db
    .prepare(
      `SELECT phones.id AS phoneId, owners.name AS ownerName, paired_at AS pairedAt, command, given_at AS givenAt, received_at AS receivedAt
       FROM phones JOIN owners ON owners.id = phones.owner_id LEFT JOIN contacts ON contacts.owner_id = owners.id
       LEFT JOIN commands ON commands.id = (SELECT max(id) FROM commands WHERE phone_id = phones.id)
       WHERE ${column} = ? ORDER BY paired_at DESC, phones.id`
    )
    .all(value)
    .map(row => ({ ...row }) as ListedPhone);
}

/** The name of whoever gives the command, kept as it is now, because the contact can change later. */
function giverName(db: DatabaseSync, { role }: Person, phoneId: string): string {
  const people = role === 'owner' ? 'owners ON owners.id' : 'contacts ON contacts.owner_id';
  return (db.prepare(`SELECT name FROM phones JOIN ${people} = phones.owner_id WHERE phones.id = ?`).get(phoneId) as { name: string }).name;
}

/** What an owner needs to stop: their number, and whether they have an email that gets the code for it. */
export function stopperOf(db: DatabaseSync, ownerId: string): { phone: string; canStop: boolean } {
  const { phone, emails } = db.prepare('SELECT phone, (SELECT count(*) FROM owner_other_emails WHERE owner_id = id) AS emails FROM owners WHERE id = ?').get(ownerId) as { phone: string; emails: number };
  return { phone, canStop: emails > 0 };
}

/**
 * Gives a phone a command, and wakes the phone if it is waiting. An owner stops only when confirmed, with the password and a
 * code sent to an email that is not on the phone: whoever holds the stolen phone may have forced the password out of them.
 */
export function giveCommand(db: DatabaseSync, person: Person, { phoneId, command, isConfirmed = false }: { phoneId: string; command: Command; isConfirmed?: boolean }, now: number): void {
  const isOwnerStop = command === 'stop' && person.role === 'owner';
  if (isOwnerStop && !isConfirmed) return refuse(403, 'An owner stops with the password and an emailed code');
  inTransaction(db, () => {
    if (!phonesOf(db, person).some(phone => phone.phoneId === phoneId)) return refuse(403, 'Phone is not one of this person');
    db.prepare('INSERT INTO commands (phone_id, command, role, name, given_at) VALUES (?, ?, ?, ?, ?)').run(phoneId, command, person.role, giverName(db, person, phoneId), now);
  });
  bell.emit(phoneId);
}

/** Reads the id of the last command the phone has, 0 for none. */
export function readAfter(query: URLSearchParams): number {
  const after = query.get('after');
  if (!/^(0|[1-9]\d{0,14})$/.test(String(after))) return refuse(400, 'Last command id is not valid');
  return Number(after);
}

/** Notes that the phone has its commands up to `after`. Refuses an id it was never given: it would miss every command up to that one. */
export function noteReceived(db: DatabaseSync, phoneId: string, after: number, now: number): void {
  if (after > 0 && db.prepare('SELECT 1 FROM commands WHERE phone_id = ? AND id = ?').get(phoneId, after) === undefined) return refuse(400, 'Last command id is not one of this phone');
  db.prepare('UPDATE commands SET received_at = ? WHERE phone_id = ? AND id <= ? AND received_at IS NULL').run(now, phoneId, after);
}

/** The phone's newest command if it is newer than `after`, or null. */
function newerThan(db: DatabaseSync, phoneId: string, after: number): GivenCommand | null {
  const command = db.prepare('SELECT id AS commandId, command, given_at AS givenAt FROM commands WHERE phone_id = ? AND id > ? ORDER BY id DESC LIMIT 1').get(phoneId, after);
  return command === undefined ? null : ({ ...command } as GivenCommand);
}

/** The phone's newest command if it is newer than `after`; if not, waits for one until the signal ends the wait. */
export async function nextCommand(db: DatabaseSync, phoneId: string, after: number, signal: AbortSignal): Promise<GivenCommand | null> {
  const waiting = newerThan(db, phoneId, after);
  if (waiting !== null) return waiting;
  try {
    await once(bell, phoneId, { signal });
  } catch (error) {
    if (!signal.aborted) throw error;
  }
  return newerThan(db, phoneId, after);
}
