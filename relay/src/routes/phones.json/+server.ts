import { json } from '@sveltejs/kit';
import { shownTo, UNCACHED } from '#lib/server/visitor.js';
import type { RequestHandler } from './$types';

/** The home page's data, which the page asks for again by itself. */
export const GET: RequestHandler = ({ cookies }) => json(shownTo(cookies), { headers: UNCACHED });
