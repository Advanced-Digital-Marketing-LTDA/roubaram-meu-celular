import { json } from '@sveltejs/kit';
import { nextCommand, noteReceived, readAfter } from '#lib/server/commands.js';
import { database } from '#lib/server/database.js';
import { carryOut } from '#lib/server/requests.js';
import type { RequestHandler } from './$types';

/** Shorter than the 30 seconds the server gives open requests when it stops. */
const HOLD_MS = 25_000;
const headers = { 'cache-control': 'no-store' };

/** Answers a paired phone as soon as it has a new command, or with 204 if none comes while the request is held. */
export const GET: RequestHandler = async ({ request, url }) => {
  const db = database();
  const { phoneId, after } = await carryOut(db, request, signed => {
    const last = readAfter(url.searchParams);
    noteReceived(db, signed.phoneId, last, Date.now());
    return { phoneId: signed.phoneId, after: last };
  });
  const command = await nextCommand(db, phoneId, after, AbortSignal.any([request.signal, AbortSignal.timeout(HOLD_MS)]));
  return command === null ? new Response(null, { status: 204, headers }) : json(command, { headers });
};
