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

/** The body `Response.json({ message })` makes, and no other: SvelteKit refuses a caller that asks for JSON with it. */
const JSON_REASON = /^\{"message":("(?:[^"\\\0-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-f]{4}))*")\}$/;

/**
 * The reason in the first part of an answer, or undefined. SvelteKit sends its refusals with a length, as text without a
 * content type or as JSON. A page or any other JSON is never copied, because it can hold what someone typed. Without a
 * length the headers may have been sent in one step, and Node then does not say what they were.
 */
function reasonIn(response: ServerResponse, first: string | Uint8Array | undefined): string | undefined {
  if (first === undefined || !response.hasHeader('content-length')) return undefined;
  const part = Buffer.from(first).toString();
  const type = response.getHeader('content-type');
  if (type === undefined) return part;
  const quoted = type === 'application/json' ? JSON_REASON.exec(part)?.[1] : undefined;
  return quoted === undefined ? undefined : (JSON.parse(quoted) as string);
}

function reasonFor(response: ServerResponse, first: string | Uint8Array | undefined): string {
  const location = response.getHeader('location');
  if (location !== undefined) return `Redirected to ${String(location).split('?')[0]}`;
  return reasonIn(response, first)?.slice(0, LONGEST_REASON) ?? response.statusMessage;
}

/** Redirects count, and an unchanged file (304) does not. */
const isRefusal = (status: number) => status >= 300 && status !== 304;

function logAnswer({ request, response }: Exchange, reason: string): void {
  logError(
    refusalEntry(reason, {
      id: crypto.randomUUID(),
      kind: 'framework',
      status: response.statusCode,
      method: String(request.method),
      path: String(request.url).split('?')[0],
      phoneId: phoneIdIn(request.headers['x-rmc-phone']),
      time: new Date()
    })
  );
}

/**
 * Logs each refusal and redirect that SvelteKit or its server answers before the handleError hook runs. Node announces
 * every request, and closes every answer once, even if the connection broke before all of it was sent.
 */
export function logOtherAnswers(): void {
  subscribe('http.server.request.start', message => {
    const { request, response } = message as Exchange;
    const write = response.write;
    let first: Parameters<typeof write>[0] | undefined;
    response.write = function (this: ServerResponse, ...args: Parameters<typeof write>) {
      first ??= args[0];
      return write.apply(this, args);
    } as typeof write;
    response.once('close', () => {
      if (isRefusal(response.statusCode) && !logged.has(request)) logAnswer({ request, response }, reasonFor(response, first));
    });
  });
}
