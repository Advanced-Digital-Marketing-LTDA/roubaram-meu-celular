import type { HandleServerError } from '@sveltejs/kit/hooks';
import { errorEntry, logError } from '#lib/server/log.js';

/** Logs every error with a new id and shows that id on the error page; SvelteKit keeps its own status and message. */
export const handleError: HandleServerError = input => {
  const id = crypto.randomUUID();
  const status = input.kind === 'unknown' ? 500 : input.error.status;
  const { event } = input;
  logError(errorEntry(input.error, { id, kind: input.kind, status, method: event.request.method, path: event.url.pathname, time: new Date() }));
  return { id };
};
