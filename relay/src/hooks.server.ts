import type { HandleServerError } from '@sveltejs/kit';
import { errorEntry, logError } from '$lib/server/log';

export const handleError: HandleServerError = ({ error, event, status, message }) => {
  const id = crypto.randomUUID();
  logError(errorEntry(error, { id, status, method: event.request.method, path: event.url.pathname, time: new Date() }));
  return { message, id };
};
