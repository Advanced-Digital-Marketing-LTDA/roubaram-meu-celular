import type { RequestEvent } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleError } from './hooks.server';

afterEach(() => vi.restoreAllMocks());

describe('handleError', () => {
  it('logs the error with a new id and returns that id with the message', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const event = { request: new Request('http://localhost/a/b', { method: 'POST' }), url: new URL('http://localhost/a/b') } as RequestEvent;
    const result = await handleError({ error: new Error('db down'), event, status: 503, message: 'Internal Error' });

    expect(result).toEqual({ message: 'Internal Error', id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(write).toHaveBeenCalledOnce();
    const logged = JSON.parse(String(write.mock.calls[0][0]));
    expect(logged).toMatchObject({ level: 'error', id: result?.id, status: 503, method: 'POST', path: '/a/b', name: 'Error', message: 'db down' });
  });

  it('gives each error its own id', async () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const event = { request: new Request('http://localhost/'), url: new URL('http://localhost/') } as RequestEvent;
    const first = await handleError({ error: 1, event, status: 500, message: 'x' });
    const second = await handleError({ error: 1, event, status: 500, message: 'x' });
    expect(first?.id).not.toBe(second?.id);
  });
});
