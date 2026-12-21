import { error, type RequestEvent } from '@sveltejs/kit';
import { errorEntry, logError } from './log.js';

/** Ends the request with an error answer. The handleError hook logs it and puts its log id in place of the empty one. */
export function refuse(status: number, reason: string): never {
  error(status, reason, { id: '' });
}

/** Logs a refusal that a page shows in its own form, which the handleError hook never sees. */
export function logRefusal(event: RequestEvent, status: number, reason: string): void {
  logError(errorEntry(new Error(reason), { id: crypto.randomUUID(), kind: 'app', status, method: event.request.method, path: event.url.pathname, time: new Date() }));
}
