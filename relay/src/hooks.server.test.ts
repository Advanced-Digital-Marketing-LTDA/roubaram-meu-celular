import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import type { RequestEvent } from '@sveltejs/kit';
import { getRequest } from '@sveltejs/kit/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleError, init } from './hooks.server';
import { logOtherAnswers, markLogged } from './lib/server/answers';

const mode = vi.hoisted(() => ({ dev: false }));
vi.mock('$app/env', () => ({
  get dev() {
    return mode.dev;
  }
}));
vi.mock('./lib/server/answers', async original => ({ ...(await original<object>()), logOtherAnswers: vi.fn(), markLogged: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(markLogged).mockClear();
});

const eventFor = (url: string, method = 'GET', platform?: App.Platform) => ({ request: new Request(url, { method }), url: new URL(url), platform }) as RequestEvent;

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

    expect(logged(write)).toMatchObject({ level: 'warn', id: result?.id, kind: 'framework', status: 404, path: '/missing', name: 'Refusal', message: 'Not Found', stack: null });
  });

  it('logs a validation error with its status', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await handleError({ kind: 'validation', error: { status: 400, message: 'Bad Request' }, issues: [], event: eventFor('http://localhost/') });

    expect(logged(write)).toMatchObject({ level: 'warn', kind: 'validation', status: 400, message: 'Bad Request' });
  });

  it('logs an app error with the status it was thrown with', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await handleError({ kind: 'app', error: { status: 410, message: 'Gone', id: 'x' }, event: eventFor('http://localhost/') });

    expect(logged(write)).toMatchObject({ level: 'warn', kind: 'app', status: 410, message: 'Gone' });
  });

  it('logs an app error from 500 at error level', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await handleError({ kind: 'app', error: { status: 503, message: 'Down', id: 'x' }, event: eventFor('http://localhost/') });

    expect(logged(write)).toMatchObject({ level: 'error', kind: 'app', status: 503 });
  });

  it.each([
    { kind: 'unknown', error: new Error('db down') },
    { kind: 'framework', error: { status: 404, message: 'Not Found' } },
    { kind: 'validation', error: { status: 400, message: 'Bad Request' }, issues: [] },
    { kind: 'app', error: { status: 401, message: 'No', id: '' } }
  ] as const)('marks the request of an error of the kind $kind, so its answer is not logged again', async input => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const req = {} as IncomingMessage;
    await handleError({ ...input, event: eventFor('http://localhost/', 'POST', { req }) } as Parameters<typeof handleError>[0]);
    expect(vi.mocked(markLogged).mock.calls).toEqual([[req]]);
  });

  it('gives each error its own id', async () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const first = await handleError({ kind: 'unknown', error: 1, event: eventFor('http://localhost/') });
    const second = await handleError({ kind: 'unknown', error: 1, event: eventFor('http://localhost/') });
    expect(first?.id).not.toBe(second?.id);
  });
});

describe('handleError on an upload that stops before its end', () => {
  const readBytes = (request: Request) => request.arrayBuffer();
  const readForm = (request: Request) => request.formData();

  /** Starts an upload to a real server, stops sending, and gives the error a route gets when it reads the upload through SvelteKit. */
  async function stoppedUpload(requestTimeout: number, { hangUp, read = readBytes }: { hangUp?: 'phone' | 'relay'; read?: typeof readBytes | typeof readForm } = {}) {
    const server = createServer({ requestTimeout, connectionsCheckingInterval: 20 }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
    let answer = '';
    socket.on('data', part => (answer += String(part)));
    socket.write('POST /api/v1/media HTTP/1.1\r\nHost: relay\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 50\r\n\r\nstart');
    const [req] = (await once(server, 'request')) as [IncomingMessage];
    const closed = once(socket, 'close');
    const failed = read(getRequest({ request: req, base: 'http://relay' })).then(
      () => expect.unreachable('The upload was read to its end'),
      (error: unknown) => error
    );
    if (hangUp === 'phone') socket.destroy();
    if (hangUp === 'relay') server.closeAllConnections();
    const error = await failed;
    await closed;
    server.close();
    return { req, error, answer };
  }

  async function lineFor(error: unknown, req: IncomingMessage) {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await handleError({ kind: 'unknown', error, event: eventFor('http://localhost/api/v1/media', 'POST', { req }) });
    return logged(write);
  }

  it.each([readBytes, readForm])('says that an upload over the time limit was refused with 408, read with %o', async read => {
    const { req, error, answer } = await stoppedUpload(100, { read });
    expect(answer).toMatch(/^HTTP\/1\.1 408 /);
    expect(await lineFor(error, req)).toMatchObject({ level: 'warn', kind: 'framework', status: 408, method: 'POST', path: '/api/v1/media', message: 'The whole request did not arrive in time', stack: null });
  });

  it.each(['phone', 'relay'] as const)('keeps a connection dropped by the %s as an unknown error', async hangUp => {
    const { req, error } = await stoppedUpload(60_000, { hangUp });
    expect(await lineFor(error, req)).toMatchObject({ level: 'error', kind: 'unknown', status: 500, message: 'aborted' });
  });

  it("keeps the relay's own error when the upload also ran out of time", async () => {
    const { req } = await stoppedUpload(100);
    expect(await lineFor(new Error('db down'), req)).toMatchObject({ level: 'error', kind: 'unknown', status: 500, message: 'db down' });
  });
});

describe('init', () => {
  afterEach(() => vi.mocked(logOtherAnswers).mockClear());

  it("logs the answers SvelteKit gives itself, but not the development server's own files", async () => {
    mode.dev = true;
    await init();
    expect(logOtherAnswers).not.toHaveBeenCalled();
    mode.dev = false;
    await init();
    expect(logOtherAnswers).toHaveBeenCalledOnce();
  });
});
