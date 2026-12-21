import type { RequestEvent } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { logRefusal, refuse } from './refusals';

afterEach(() => vi.restoreAllMocks());

describe('refuse', () => {
  it('stops the request with the status and reason', () => {
    expect(() => refuse(403, 'No')).toThrow(expect.objectContaining({ status: 403, body: { status: 403, message: 'No', id: '' } }));
  });
});

describe('logRefusal', () => {
  it('logs a refusal the page answers itself, with a new id', () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const event = { request: new Request('http://localhost/parear?x=1', { method: 'POST' }), url: new URL('http://localhost/parear?x=1') } as RequestEvent;
    logRefusal(event, 403, 'Wrong key');
    logRefusal(event, 403, 'Wrong key');
    const [first, second] = write.mock.calls.map(call => JSON.parse(String(call[0])));
    expect(first).toMatchObject({ level: 'warn', kind: 'app', status: 403, method: 'POST', path: '/parear', message: 'Wrong key', id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(Math.abs(Date.now() - Date.parse(first.time))).toBeLessThan(60_000);
    expect(second.id).not.toBe(first.id);
  });
});
