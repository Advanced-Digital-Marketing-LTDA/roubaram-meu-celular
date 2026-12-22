import { error, type RequestEvent } from '@sveltejs/kit';
import { markLogged } from './answers.js';
import { logError, phoneIdIn, refusalEntry, type ErrorContext, type ErrorKind } from './log.js';

/** Ends the request with an error answer. The handleError hook logs it and puts its log id in place of the empty one. */
export function refuse(status: number, reason: string): never {
  error(status, reason, { id: '' });
}

/** What the log says about a request, under a new id. Call it to log the request: its answer is then not logged again. */
export function contextOf(event: RequestEvent, kind: ErrorKind, status: number): ErrorContext {
  // The development server gives no platform, and does not log answers.
  if (event.platform) markLogged(event.platform.req);
  return { id: crypto.randomUUID(), kind, status, method: event.request.method, path: event.url.pathname, phoneId: phoneIdIn(event.request.headers.get('x-rmc-phone')), time: new Date() };
}

/** Logs a refusal that a page shows in its own form, which the handleError hook never sees. */
export function logRefusal(event: RequestEvent, status: number, reason: string): void {
  logError(refusalEntry(reason, contextOf(event, 'app', status)));
}
