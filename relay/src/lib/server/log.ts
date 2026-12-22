import { inspect } from 'node:util';

export type LogLevel = 'warn' | 'error';

/** The kind SvelteKit gives an error it hands to the handleError hook. */
export type ErrorKind = 'app' | 'framework' | 'unknown' | 'validation';

export interface ErrorContext {
  id: string;
  kind: ErrorKind;
  status: number;
  method: string;
  path: string;
  /** The phone the request says it comes from, whether or not its signature was checked. */
  phoneId: string | null;
  time: Date;
}

export interface ErrorEntry {
  level: LogLevel;
  time: string;
  id: string;
  kind: ErrorKind;
  status: number;
  method: string;
  path: string;
  phoneId: string | null;
  name: string;
  message: string;
  stack: string | null;
}

export function levelFor(kind: ErrorKind, status: number): LogLevel {
  return kind === 'unknown' || status >= 500 ? 'error' : 'warn';
}

const baseEntry = ({ id, kind, status, method, path, phoneId, time }: ErrorContext) => ({
  level: levelFor(kind, status),
  time: time.toISOString(),
  id,
  kind,
  status,
  method,
  path,
  phoneId
});

/** The line for something that was thrown and not expected. */
export function errorEntry(error: unknown, context: ErrorContext): ErrorEntry {
  const base = baseEntry(context);
  if (error instanceof Error) {
    return { ...base, name: error.name, message: error.message, stack: error.stack ?? null };
  }
  return { ...base, name: 'NonError', message: inspect(error), stack: null };
}

/** The line for a request that was refused for a known reason. */
export const refusalEntry = (reason: string, context: ErrorContext): ErrorEntry => ({ ...baseEntry(context), name: 'Refusal', message: reason, stack: null });

/** The phone id in an `x-rmc-phone` header, or null if it is missing or not an id, so that nothing else sent there reaches the log. */
export const phoneIdIn = (header: string | string[] | null | undefined): string | null =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.exec(String(header))?.[0] ?? null;

export function formatEntry(entry: ErrorEntry): string {
  return JSON.stringify(entry) + '\n';
}

export function logError(entry: ErrorEntry): void {
  process.stderr.write(formatEntry(entry));
}
