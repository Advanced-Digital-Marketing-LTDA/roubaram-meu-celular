import { json } from '@sveltejs/kit';
import { database } from '#lib/server/database.js';
import { readPosition, takeIn } from '#lib/server/intake.js';
import type { RequestHandler } from './$types';

/** Takes in a position from a paired phone. */
export const POST: RequestHandler = async ({ request }) => json(await takeIn(database(), request, readPosition), { status: 201 });
