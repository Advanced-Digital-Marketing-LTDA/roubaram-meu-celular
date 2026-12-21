import { json } from '@sveltejs/kit';
import { database } from '#lib/server/database.js';
import { parsePerson, saveContact } from '#lib/server/people.js';
import { refuse } from '#lib/server/refusals.js';
import { carryOut, readJson } from '#lib/server/requests.js';
import type { RequestHandler } from './$types';

/** Replaces the trusted contact of the owner whose phone signed the request. */
export const PUT: RequestHandler = async ({ request }) => {
  const db = database();
  const contact = await carryOut(db, request, signed => {
    const result = parsePerson(readJson(signed.body));
    if ('invalid' in result) return refuse(400, `Contact is not valid: ${result.invalid.join(', ')}`);
    if (!saveContact(db, signed.ownerId, result.person, Date.now(), signed)) return refuse(409, 'Contact was replaced by a newer request');
    return result.person;
  });
  return json(contact);
};
