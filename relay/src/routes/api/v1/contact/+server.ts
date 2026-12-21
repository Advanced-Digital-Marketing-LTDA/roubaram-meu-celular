import { json } from '@sveltejs/kit';
import { database } from '#lib/server/database.js';
import { parsePerson, saveContact } from '#lib/server/people.js';
import { refuse } from '#lib/server/refusals.js';
import { readJson, readSigned } from '#lib/server/requests.js';
import type { RequestHandler } from './$types';

/** Replaces the trusted contact of the owner whose phone signed the request. */
export const PUT: RequestHandler = async ({ request }) => {
  const db = database();
  const { ownerId, body } = await readSigned(db, request);
  const result = parsePerson(readJson(body));
  if ('invalid' in result) return refuse(400, `Contact is not valid: ${result.invalid.join(', ')}`);
  saveContact(db, ownerId, result.person, Date.now());
  return json(result.person);
};
