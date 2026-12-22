import { json } from '@sveltejs/kit';
import { database } from '#lib/server/database.js';
import { readEvent, takeIn } from '#lib/server/intake.js';
import type { RequestHandler } from './$types';

/** Takes in an event from a paired phone. */
export const POST: RequestHandler = async ({ request }) => json(await takeIn(database(), request, readEvent), { status: 201 });
