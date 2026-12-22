import { once } from 'node:events';
import { Agent, createServer, request as send, type IncomingMessage, type OutgoingHttpHeaders, type RequestListener } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import * as fc from 'fast-check';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { logOtherAnswers, markLogged } from './answers';

const PHONE = '0b1f6a52-6a0c-4c55-9d1f-3f1f0f2d7a11';

beforeAll(() => logOtherAnswers());
afterEach(() => vi.restoreAllMocks());

/** Sends one request to a real server that answers with `listener`, and gives the answer and the lines it logged. */
async function ask(listener: RequestListener, { path = '/', method = 'GET', headers = {} }: { path?: string; method?: string; headers?: OutgoingHttpHeaders } = {}) {
  const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const server = createServer(listener).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const outgoing = send({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method, headers, agent: false }).end();
    const [incoming] = (await once(outgoing, 'response')) as [IncomingMessage];
    const body = Buffer.concat(await incoming.toArray()).toString();
    return { status: incoming.statusCode, body, lines: write.mock.calls.map(([line]) => JSON.parse(String(line))) };
  } finally {
    write.mockRestore();
    server.close();
    await once(server, 'close');
  }
}

/** Answers the way SvelteKit does: each header, the length, the status and then the text, in one part or more. */
const withText =
  (status: number, text: string | string[], headers: Record<string, string> = {}): RequestListener =>
  (_, response) => {
    const parts = [text].flat().map(part => Buffer.from(part));
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    response.setHeader('content-length', Buffer.concat(parts).length);
    response.writeHead(status);
    for (const part of parts) response.write(part);
    response.end();
  };

describe('logOtherAnswers', () => {
  it('logs a refusal that nothing else logged, with the reason the caller was given', async () => {
    const { lines } = await ask(withText(405, 'PUT method not allowed'), { path: '/api/v1/events?name=Carol', method: 'PUT', headers: { 'x-rmc-phone': PHONE } });
    expect(lines).toEqual([
      {
        level: 'warn',
        time: expect.any(String),
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        kind: 'framework',
        status: 405,
        method: 'PUT',
        path: '/api/v1/events',
        phoneId: PHONE,
        name: 'Refusal',
        message: 'PUT method not allowed',
        stack: null
      }
    ]);
    expect(Math.abs(Date.now() - Date.parse(lines[0].time))).toBeLessThan(60_000);
  });

  it('gives each line its own id', async () => {
    const [first, second] = [await ask(withText(403, 'No')), await ask(withText(403, 'No'))];
    expect(first.lines[0].id).not.toBe(second.lines[0].id);
  });

  it('says where a redirect leads, without its query', async () => {
    const { lines } = await ask(withText(308, [], { location: '../events?name=Carol' }));
    expect(lines).toMatchObject([{ level: 'warn', status: 308, message: 'Redirected to ../events' }]);
  });

  it('gives the name of the status when there is no text', async () => {
    const { lines } = await ask((_, response) => response.writeHead(500).end());
    expect(lines).toMatchObject([{ level: 'error', status: 500, message: 'Internal Server Error' }]);
  });

  it('gives the name of the status for a HEAD request, whose answer has a length but no text', async () => {
    const { lines } = await ask((_, response) => response.setHeader('content-length', 22).writeHead(405).end(), { method: 'HEAD' });
    expect(lines).toMatchObject([{ status: 405, method: 'HEAD', message: 'Method Not Allowed' }]);
  });

  it('never copies a page or JSON, which can hold what someone typed', async () => {
    for (const type of ['text/html', 'application/json']) {
      const { body, lines } = await ask(withText(403, 'Carol +5511999990000', { 'content-type': type }));
      expect(body).toBe('Carol +5511999990000');
      expect(lines).toMatchObject([{ status: 403, message: 'Forbidden' }]);
    }
  });

  it('never copies text whose content type it cannot see, because all headers were sent in one step', async () => {
    const { body, lines } = await ask((_, response) => {
      response.writeHead(403, { 'content-type': 'text/html' });
      response.write('Carol');
      response.end();
    });
    expect(body).toBe('Carol');
    expect(lines).toMatchObject([{ status: 403, message: 'Forbidden' }]);
  });

  it('keeps the reason SvelteKit gives as JSON to a caller that asks for JSON', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: 'binary', maxLength: 60 }), async reason => {
        const { lines } = await ask(withText(403, JSON.stringify({ message: reason }), { 'content-type': 'application/json' }));
        expect(lines).toMatchObject([{ status: 403, message: Buffer.from(reason).toString() }]);
      }),
      { numRuns: 60 }
    );
  });

  it('never copies JSON of any other shape', async () => {
    for (const body of ['{"message":"Carol","phone":"1"}', '{"type":"error","message":"Carol"}', '[{"message":"Carol"}]', ' {"message":"Carol"}', '{"message":"Carol"} Carol', '{"message":["Carol"]}', '{"message":"Carol\\x"}', '{"message":"Carol\n"}', '{"message":"Carol\\u12"}']) {
      const { lines } = await ask(withText(403, body, { 'content-type': 'application/json' }));
      expect(lines).toMatchObject([{ status: 403, message: 'Forbidden' }]);
    }
    const { lines } = await ask(withText(403, '{"message":"Carol"}', { 'content-type': 'text/html' }));
    expect(lines).toMatchObject([{ status: 403, message: 'Forbidden' }]);
  });

  it('logs a refusal whose connection breaks before the caller has the whole answer', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const finished: boolean[] = [];
    const server = createServer((_, response) => {
      response.setHeader('content-length', 100);
      response.writeHead(405);
      response.write('PUT method not allowed');
      response.once('close', () => finished.push(response.writableFinished));
      setImmediate(() => response.destroy());
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const socket = connect((server.address() as AddressInfo).port, '127.0.0.1').resume();
    socket.write('PUT /api/v1/events HTTP/1.1\r\nHost: relay\r\n\r\n');
    await once(socket, 'close');
    server.close();
    await once(server, 'close');
    expect(finished).toEqual([false]);
    expect(write.mock.calls.map(([line]) => JSON.parse(String(line)))).toMatchObject([{ status: 405, method: 'PUT', path: '/api/v1/events', message: 'PUT method not allowed' }]);
  });

  it('keeps the first 200 characters of a long reason', async () => {
    const { lines } = await ask(withText(400, 'x'.repeat(150) + 'y'.repeat(150)));
    expect(lines[0].message).toBe('x'.repeat(150) + 'y'.repeat(50));
  });

  it('sends every part of a longer answer, and keeps the first as the reason', async () => {
    const { body, lines } = await ask(withText(403, ['first', 'second']));
    expect(body).toBe('firstsecond');
    expect(lines).toMatchObject([{ message: 'first' }]);
  });

  it('passes on the encoding and callback of a write, and its result', async () => {
    const calledBack = vi.fn();
    const results: boolean[] = [];
    const { body } = await ask((_, response) => {
      results.push(response.write('4f6c61', 'hex', calledBack));
      response.end();
    });
    expect(body).toBe('Ola');
    expect(results).toEqual([true]);
    expect(calledBack).toHaveBeenCalledOnce();
  });

  it('leaves out an answer whose error is logged already', async () => {
    const { status, lines } = await ask((request, response) => {
      markLogged(request);
      withText(401, 'Request is not signed')(request, response as never);
    });
    expect(status).toBe(401);
    expect(lines).toEqual([]);
  });

  it('logs a refusal on a connection whose earlier request was logged already', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const sockets = new Set<unknown>();
    const server = createServer((request, response) => {
      sockets.add(request.socket);
      if (request.url === '/first') markLogged(request);
      withText(403, 'No')(request, response as never);
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    for (const path of ['/first', '/second']) {
      const [incoming] = (await once(send({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, agent }).end(), 'response')) as [IncomingMessage];
      await incoming.toArray();
    }
    agent.destroy();
    server.close();
    await once(server, 'close');
    expect(sockets.size).toBe(1);
    expect(write.mock.calls.map(([line]) => JSON.parse(String(line)).path)).toEqual(['/second']);
  });

  it('logs every answer from 300 except an unchanged file, and no other', async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.integer({ min: 200, max: 599 }), fc.constantFrom(200, 299, 300, 303, 304, 305)), async status => {
        const { lines } = await ask((_, response) => response.writeHead(status).end());
        expect(lines.map(line => line.status)).toEqual(status >= 300 && status !== 304 ? [status] : []);
      }),
      { numRuns: 60 }
    );
  });
});
