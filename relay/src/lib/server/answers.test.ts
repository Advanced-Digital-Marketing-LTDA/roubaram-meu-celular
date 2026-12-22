import { once } from 'node:events';
import { Agent, createServer, request as send, type IncomingMessage, type RequestListener, type RequestOptions } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import * as fc from 'fast-check';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { logOtherAnswers, markLogged } from './answers';

const PHONE = '0b1f6a52-6a0c-4c55-9d1f-3f1f0f2d7a11';

beforeAll(() => logOtherAnswers());
afterEach(() => vi.restoreAllMocks());

/** Runs a real server that answers with `listener` while `talk` uses its port, and gives the lines it logged. */
async function linesFrom(listener: RequestListener, talk: (port: number) => Promise<unknown>) {
  const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const server = createServer(listener).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    await talk((server.address() as AddressInfo).port);
    return write.mock.calls.map(([line]) => JSON.parse(String(line)));
  } finally {
    write.mockRestore();
    server.close();
    await once(server, 'close');
  }
}

async function get(port: number, options: RequestOptions) {
  const [incoming] = (await once(send({ host: '127.0.0.1', port, agent: false, ...options }).end(), 'response')) as [IncomingMessage];
  return { status: incoming.statusCode, body: Buffer.concat(await incoming.toArray()).toString() };
}

/** Sends one request to a server that answers with `listener`, and gives the answer and the lines it logged. */
async function ask(listener: RequestListener, options: RequestOptions = {}) {
  let answer: Awaited<ReturnType<typeof get>> | undefined;
  const lines = await linesFrom(listener, async port => (answer = await get(port, options)));
  return { ...answer, lines };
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

  const onlyStatus = (status: number): RequestListener => (_, response) => response.writeHead(status).end();
  const headersInOneStep: RequestListener = (_, response) => {
    response.writeHead(403, { 'content-type': 'text/html' }).write('Carol');
    response.end();
  };

  it.each([
    { why: 'there is no text', listener: onlyStatus(500), line: { level: 'error', status: 500, message: 'Internal Server Error' } },
    { why: 'a HEAD answer has a length but no text', method: 'HEAD', listener: withText(405, []), line: { status: 405, method: 'HEAD', message: 'Method Not Allowed' } },
    { why: 'all headers were sent in one step, so the type of the text is not known', listener: headersInOneStep, line: { message: 'Forbidden' } },
    { why: 'the text is a page', listener: withText(403, 'Carol', { 'content-type': 'text/html' }), line: { message: 'Forbidden' } },
    { why: 'a page holds what looks like a reason', listener: withText(403, '{"message":"Carol"}', { 'content-type': 'text/html' }), line: { message: 'Forbidden' } }
  ])('gives only the name of the status when $why', async ({ listener, method, line }) => {
    expect((await ask(listener, { method })).lines).toMatchObject([line]);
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

  it.each(['Carol', '{"message":"Carol","phone":"1"}', '{"type":"error","message":"Carol"}', '[{"message":"Carol"}]', ' {"message":"Carol"}', '{"message":"Carol"} Carol', '{"message":["Carol"]}', '{"message":"Carol\\x"}', '{"message":"Carol\\/"}', '{"message":"Carol\n"}', '{"message":"Carol\\u12"}'])(
    'never copies JSON of any other shape, which can hold what someone typed: %j',
    async body => {
      expect(await ask(withText(403, body, { 'content-type': 'application/json' }))).toMatchObject({ body, lines: [{ status: 403, message: 'Forbidden' }] });
    }
  );

  it('logs a refusal whose connection breaks before the caller has the whole answer', async () => {
    const finished: boolean[] = [];
    const breakOff: RequestListener = (_, response) => {
      response.setHeader('content-length', 100).writeHead(405).write('PUT method not allowed');
      response.once('close', () => finished.push(response.writableFinished));
      setImmediate(() => response.destroy());
    };
    const lines = await linesFrom(breakOff, async port => {
      const socket = connect(port, '127.0.0.1').resume();
      socket.write('PUT /api/v1/events HTTP/1.1\r\nHost: relay\r\n\r\n');
      await once(socket, 'close');
    });
    expect(finished).toEqual([false]);
    expect(lines).toMatchObject([{ status: 405, method: 'PUT', path: '/api/v1/events', message: 'PUT method not allowed' }]);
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

  it('leaves out an answer whose error is logged already, and logs the next refusal on the same connection', async () => {
    const sockets = new Set<unknown>();
    const refuseBoth: RequestListener = (request, response) => {
      sockets.add(request.socket);
      if (request.url === '/first') markLogged(request);
      withText(403, 'No')(request, response as never);
    };
    const lines = await linesFrom(refuseBoth, async port => {
      const agent = new Agent({ keepAlive: true, maxSockets: 1 });
      for (const path of ['/first', '/second']) expect(await get(port, { path, agent })).toEqual({ status: 403, body: 'No' });
      agent.destroy();
    });
    expect(sockets.size).toBe(1);
    expect(lines).toMatchObject([{ path: '/second' }]);
  });

  it('logs every answer from 300 except an unchanged file, and no other', async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.integer({ min: 200, max: 599 }), fc.constantFrom(200, 299, 300, 303, 304, 305)), async status => {
        const { lines } = await ask(onlyStatus(status));
        expect(lines.map(line => line.status)).toEqual(status >= 300 && status !== 304 ? [status] : []);
      }),
      { numRuns: 60 }
    );
  });
});
