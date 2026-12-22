import type { IncomingMessage } from 'node:http';
import type { HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { logOtherAnswers } from '#lib/server/answers.js';
import { errorEntry, logError, refusalEntry } from '#lib/server/log.js';
import { contextOf } from '#lib/server/refusals.js';

/** In development the same server also sends Vite's own files, whose answers are not the relay's. */
export const init: ServerInit = () => {
  if (!dev) logOtherAnswers();
};

/** Node answers 408 itself and then ends the request with the same error as a dropped connection; the socket keeps the cause. */
const ranOutOfTime = (error: unknown, request: IncomingMessage | undefined) =>
  request !== undefined && error === request.errored && (request.socket.errored as NodeJS.ErrnoException | null)?.code === 'ERR_HTTP_REQUEST_TIMEOUT';

/** Logs every error with a new id and shows that id on the error page; SvelteKit keeps its own status and message. */
export const handleError: HandleServerError = input => {
  const { event } = input;
  if (input.kind === 'unknown' && !ranOutOfTime(input.error, event.platform?.req)) {
    const context = contextOf(event, input.kind, 500);
    logError(errorEntry(input.error, context));
    return { id: context.id };
  }
  const [context, reason] =
    input.kind === 'unknown'
      ? [contextOf(event, 'framework', 408), 'The whole request did not arrive in time']
      : [contextOf(event, input.kind, input.error.status), input.error.message];
  logError(refusalEntry(reason, context));
  return { id: context.id };
};
