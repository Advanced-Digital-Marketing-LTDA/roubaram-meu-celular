import type { RequestEvent } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleError } from './hooks.server';

afterEach(() => vi.restoreAllMocks());

const eventFor = (url: string, method = 'GET') => ({ request: new Request(url, { method }), url: new URL(url) }) as RequestEvent;

function logged(write: ReturnType<typeof vi.spyOn>) {
  expect(write).toHaveBeenCalledOnce();
  return JSON.parse(String(write.mock.calls[0][0]));
}

describe('handleError', () => {
  it('logs an unknown error at error level with status 500 and returns only its new id', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const result = await handleError({ kind: 'unknown', error: new Error('db down'), event: eventFor('http://localhost/a/b', 'POST') });

    expect(result).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(logged(write)).toMatchObject({ level: 'error', id: result?.id, kind: 'unknown', status: 500, method: 'POST', path: '/a/b', name: 'Error', message: 'db down' });
  });

  it('logs a framework error with the status SvelteKit gave it', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const result = await handleError({ kind: 'framework', error: { status: 404, message: 'Not Found' }, event: eventFor('http://localhost/missing') });

    expect(logged(write)).toMatchObject({ level: 'warn', id: result?.id, kind: 'framework', status: 404, path: '/missing' });
  });

  it('logs a validation error with its status', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await handleError({ kind: 'validation', error: { status: 400, message: 'Bad Request' }, issues: [], event: eventFor('http://localhost/') });

    expect(logged(write)).toMatchObject({ level: 'warn', kind: 'validation', status: 400 });
  });

  it('logs an app error with the status it was thrown with', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await handleError({ kind: 'app', error: { status: 410, message: 'Gone', id: 'x' }, event: eventFor('http://localhost/') });

    expect(logged(write)).toMatchObject({ level: 'warn', kind: 'app', status: 410 });
  });

  it('logs an app error from 500 at error level', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await handleError({ kind: 'app', error: { status: 503, message: 'Down', id: 'x' }, event: eventFor('http://localhost/') });

    expect(logged(write)).toMatchObject({ level: 'error', kind: 'app', status: 503 });
  });

  it('gives each error its own id', async () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const first = await handleError({ kind: 'unknown', error: 1, event: eventFor('http://localhost/') });
    const second = await handleError({ kind: 'unknown', error: 1, event: eventFor('http://localhost/') });
    expect(first?.id).not.toBe(second?.id);
  });
});
