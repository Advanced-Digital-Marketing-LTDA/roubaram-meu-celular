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
  name: string;
  message: string;
  stack: string | null;
}

export function levelFor(kind: ErrorKind, status: number): LogLevel {
  return kind === 'unknown' || status >= 500 ? 'error' : 'warn';
}

export function errorEntry(error: unknown, context: ErrorContext): ErrorEntry {
  const base = {
    level: levelFor(context.kind, context.status),
    time: context.time.toISOString(),
    id: context.id,
    kind: context.kind,
    status: context.status,
    method: context.method,
    path: context.path
  };
  if (error instanceof Error) {
    return { ...base, name: error.name, message: error.message, stack: error.stack ?? null };
  }
  return { ...base, name: 'NonError', message: inspect(error), stack: null };
}

export function formatEntry(entry: ErrorEntry): string {
  return JSON.stringify(entry) + '\n';
}

export function logError(entry: ErrorEntry): void {
  process.stderr.write(formatEntry(entry));
}
