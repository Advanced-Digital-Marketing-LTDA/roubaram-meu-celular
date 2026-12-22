import type { IncomingMessage } from 'node:http';
import type { RequestEvent } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markLogged } from './answers';
import { contextOf, logRefusal, refuse } from './refusals';

vi.mock('./answers', () => ({ markLogged: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(markLogged).mockClear();
});

const PHONE = '0b1f6a52-6a0c-4c55-9d1f-3f1f0f2d7a11';
const request = {} as IncomingMessage;
const eventFor = (phoneId: string, platform?: App.Platform) => {
  const url = new URL('http://localhost/parear?x=1');
  return { request: new Request(url, { method: 'POST', headers: { 'x-rmc-phone': phoneId } }), url, platform } as RequestEvent;
};

describe('refuse', () => {
  it('stops the request with the status and reason', () => {
    expect(() => refuse(403, 'No')).toThrow(expect.objectContaining({ status: 403, body: { status: 403, message: 'No', id: '' } }));
  });
});

describe('logRefusal', () => {
  it('logs a refusal the page answers itself, with a new id', () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const event = eventFor(PHONE, { req: request });
    logRefusal(event, 403, 'Wrong key');
    logRefusal(event, 403, 'Wrong key');
    const [first, second] = write.mock.calls.map(call => JSON.parse(String(call[0])));
    expect(first).toMatchObject({ level: 'warn', kind: 'app', status: 403, method: 'POST', path: '/parear', phoneId: PHONE, name: 'Refusal', message: 'Wrong key', stack: null, id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(Math.abs(Date.now() - Date.parse(first.time))).toBeLessThan(60_000);
    expect(second.id).not.toBe(first.id);
    expect(vi.mocked(markLogged).mock.calls).toEqual([[request], [request]]);
  });
});

describe('contextOf', () => {
  it('marks the request as logged, so its answer is not logged again', () => {
    contextOf(eventFor(PHONE, { req: request }), 'app', 400);
    expect(vi.mocked(markLogged).mock.calls).toEqual([[request]]);
  });

  it('works in the development server, which gives no request to mark', () => {
    expect(contextOf(eventFor('not an id'), 'framework', 404)).toMatchObject({ kind: 'framework', status: 404, method: 'POST', path: '/parear', phoneId: null });
    expect(markLogged).not.toHaveBeenCalled();
  });
});
