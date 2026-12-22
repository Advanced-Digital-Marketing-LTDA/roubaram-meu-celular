import { json } from '@sveltejs/kit';
import { database } from '#lib/server/database.js';
import { readMedia, takeIn } from '#lib/server/intake.js';
import type { RequestHandler } from './$types';

/** Takes in a photo, video or audio clip from a paired phone. */
export const POST: RequestHandler = async ({ request, url }) => json(await takeIn(database(), request, body => readMedia(url.searchParams, body)), { status: 201 });
