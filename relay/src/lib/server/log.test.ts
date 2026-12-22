import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorEntry, formatEntry, levelFor, logError, phoneIdIn, refusalEntry } from './log';

const context = { id: 'abc', kind: 'framework' as const, status: 500, method: 'GET', path: '/x', phoneId: null, time: new Date('2026-12-21T12:00:00.000Z') };

const contexts = fc.record({
  id: fc.uuid(),
  kind: fc.constantFrom('app', 'framework', 'unknown', 'validation'),
  status: fc.integer({ min: 400, max: 599 }),
  method: fc.constantFrom('GET', 'POST', 'PUT', 'DELETE'),
  path: fc.webPath(),
  phoneId: fc.option(fc.uuid()),
  time: fc.date({ min: new Date('2000-01-01'), max: new Date('2100-01-01'), noInvalidDate: true })
});

afterEach(() => vi.restoreAllMocks());

describe('levelFor', () => {
  it('is error from 500 and warn below', () => {
    expect(levelFor('framework', 499)).toBe('warn');
    expect(levelFor('framework', 500)).toBe('error');
  });

  it('is error for any unknown error, whatever its status', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 100, max: 599 }), status => {
        expect(levelFor('unknown', status)).toBe('error');
      })
    );
  });
});

describe('errorEntry', () => {
  it('keeps the name, message and stack of an Error', () => {
    const error = new TypeError('broken');
    expect(errorEntry(error, context)).toEqual({
      level: 'error',
      time: '2026-12-21T12:00:00.000Z',
      id: 'abc',
      kind: 'framework',
      status: 500,
      method: 'GET',
      path: '/x',
      phoneId: null,
      name: 'TypeError',
      message: 'broken',
      stack: error.stack
    });
  });

  it('records an Error without a stack as null', () => {
    const error = new Error('no stack');
    error.stack = undefined;
    expect(errorEntry(error, context).stack).toBeNull();
  });

  it('describes a thrown non-Error value', () => {
    const entry = errorEntry({ code: 7 }, { ...context, status: 404 });
    expect(entry).toMatchObject({ level: 'warn', name: 'NonError', message: '{ code: 7 }', stack: null });
  });

  it('turns any thrown value and context into one line of JSON that keeps the context', async () => {
    await fc.assert(
      fc.property(fc.anything(), contexts, (thrown, ctx) => {
        const line = formatEntry(errorEntry(thrown, ctx));
        expect(line.endsWith('\n')).toBe(true);
        expect(line.slice(0, -1)).not.toContain('\n');
        const parsed = JSON.parse(line);
        expect(parsed).toMatchObject({
          id: ctx.id,
          kind: ctx.kind,
          status: ctx.status,
          method: ctx.method,
          path: ctx.path,
          phoneId: ctx.phoneId,
          time: ctx.time.toISOString(),
          level: ctx.kind === 'unknown' || ctx.status >= 500 ? 'error' : 'warn'
        });
      })
    );
  });

  it('keeps any Error message exactly', async () => {
    await fc.assert(
      fc.property(fc.string(), contexts, (message, ctx) => {
        expect(JSON.parse(formatEntry(errorEntry(new Error(message), ctx))).message).toBe(message);
      })
    );
  });
});

describe('refusalEntry', () => {
  it('keeps the reason as plain text, with no stack', () => {
    expect(refusalEntry('Request is not signed', { ...context, kind: 'app', status: 401, phoneId: 'p' })).toEqual({
      level: 'warn',
      time: '2026-12-21T12:00:00.000Z',
      id: 'abc',
      kind: 'app',
      status: 401,
      method: 'GET',
      path: '/x',
      phoneId: 'p',
      name: 'Refusal',
      message: 'Request is not signed',
      stack: null
    });
  });
});

describe('phoneIdIn', () => {
  it('takes any well-formed id', async () => {
    await fc.assert(
      fc.property(fc.uuid(), id => {
        expect(phoneIdIn(id)).toBe(id);
      })
    );
  });

  it('refuses anything around or in place of an id', async () => {
    const id = '0b1f6a52-6a0c-4c55-9d1f-3f1f0f2d7a11';
    for (const value of [null, undefined, '', `${id}, ${id}`, `${id}x`, `x${id}`, id.replaceAll('-', ''), id.toUpperCase(), id.replace('0', 'g')]) expect(phoneIdIn(value)).toBeNull();
    await fc.assert(
      fc.property(fc.string(), value => {
        expect(phoneIdIn(value)).toBeNull();
      })
    );
  });
});

describe('logError', () => {
  it('writes the formatted entry to stderr', () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const entry = errorEntry(new Error('boom'), context);
    logError(entry);
    expect(write).toHaveBeenCalledExactlyOnceWith(formatEntry(entry));
  });
});
