import type { Cookies } from '@sveltejs/kit';
import { phonesOf, stopperOf } from './commands.js';
import { database } from './database.js';
import { personWith, type Person } from './sessions.js';

export const COOKIE = 'rmc-session';
/** For every answer that depends on who is signed in. */
export const UNCACHED = { 'cache-control': 'private, no-store' };

/** Who sent the request, or null if nobody is signed in. */
export const visitor = (cookies: Pick<Cookies, 'get'>): Person | null => personWith(database(), cookies.get(COOKIE), Date.now());

/** What the home page shows whoever is signed in. */
export function shownTo(cookies: Pick<Cookies, 'get'>) {
  const person = visitor(cookies);
  if (person === null) return { signedIn: null };
  const canStop = person.role === 'contact' || stopperOf(database(), person.ownerId).canStop;
  return { signedIn: { role: person.role, canStop, phones: phonesOf(database(), person) } };
}
