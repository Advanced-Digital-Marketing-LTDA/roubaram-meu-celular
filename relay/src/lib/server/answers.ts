import { subscribe } from 'node:diagnostics_channel';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { logError, phoneIdIn, refusalEntry } from './log.js';

interface Exchange {
  request: IncomingMessage;
  response: ServerResponse;
}

const LONGEST_REASON = 200;
const logged = new WeakSet<IncomingMessage>();

/** Notes that a request's error is in the log, so its answer is not logged again. */
export function markLogged(request: IncomingMessage): void {
  logged.add(request);
}

/**
 * Keeps the start of the text SvelteKit refuses a request with, which it sends with a length and no content type. A page or
 * JSON is never kept, because it can hold what someone typed. Without a length the headers may have been sent in one step,
 * and Node then does not say what they were.
 */
function keepReason(response: ServerResponse, reasons: WeakMap<ServerResponse, string>): void {
  const write = response.write;
  response.write = function (this: ServerResponse, ...args: Parameters<typeof write>) {
    const isReason = response.hasHeader('content-length') && !response.hasHeader('content-type');
    if (isReason && !reasons.has(response)) reasons.set(response, Buffer.from(args[0]).toString().slice(0, LONGEST_REASON));
    return write.apply(this, args);
  } as typeof write;
}

function reasonFor(response: ServerResponse, kept: string | undefined): string {
  const location = response.getHeader('location');
  if (location !== undefined) return `Redirected to ${String(location).split('?')[0]}`;
  return kept ?? response.statusMessage;
}

/**
 * Logs each refusal and redirect that SvelteKit or its server answers before the handleError hook runs. Node announces
 * every answer it finishes. An unchanged file (304) is not a refusal.
 */
export function logOtherAnswers(): void {
  const reasons = new WeakMap<ServerResponse, string>();
  subscribe('http.server.request.start', message => keepReason((message as Exchange).response, reasons));
  subscribe('http.server.response.finish', message => {
    const { request, response } = message as Exchange;
    const status = response.statusCode;
    if (status < 300 || status === 304 || logged.has(request)) return;
    logError(
      refusalEntry(reasonFor(response, reasons.get(response)), {
        id: crypto.randomUUID(),
        kind: 'framework',
        status,
        method: String(request.method),
        path: String(request.url).split('?')[0],
        phoneId: phoneIdIn(request.headers['x-rmc-phone']),
        time: new Date()
      })
    );
  });
}
