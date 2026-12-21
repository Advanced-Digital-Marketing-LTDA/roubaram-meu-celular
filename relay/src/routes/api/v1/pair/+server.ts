import { json } from '@sveltejs/kit';
import { database } from '#lib/server/database.js';
import { pairPhone } from '#lib/server/pairing.js';
import { readJson } from '#lib/server/requests.js';
import type { RequestHandler } from './$types';

/** Pairs the phone that scanned a QR code from /parear. */
export const POST: RequestHandler = async ({ request }) => {
  const input = readJson(new Uint8Array(await request.arrayBuffer()));
  return json({ phoneId: pairPhone(database(), input, Date.now()) }, { status: 201 });
};
