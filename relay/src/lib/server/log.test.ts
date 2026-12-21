import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorEntry, formatEntry, levelFor, logError } from './log';

const context = { id: 'abc', status: 500, method: 'GET', path: '/x', time: new Date('2026-12-21T12:00:00.000Z') };

const contexts = fc.record({
  id: fc.uuid(),
  status: fc.integer({ min: 400, max: 599 }),
  method: fc.constantFrom('GET', 'POST', 'PUT', 'DELETE'),
  path: fc.webPath(),
  time: fc.date({ min: new Date('2000-01-01'), max: new Date('2100-01-01'), noInvalidDate: true })
});

afterEach(() => vi.restoreAllMocks());

describe('levelFor', () => {
  it('is error from 500 and warn below', () => {
    expect(levelFor(499)).toBe('warn');
    expect(levelFor(500)).toBe('error');
  });
});

describe('errorEntry', () => {
  it('keeps the name, message and stack of an Error', () => {
    const error = new TypeError('broken');
    expect(errorEntry(error, context)).toEqual({
      level: 'error',
      time: '2026-12-21T12:00:00.000Z',
      id: 'abc',
      status: 500,
      method: 'GET',
      path: '/x',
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

  it('turns any thrown value and context into one line of JSON that keeps the context', () => {
    fc.assert(
      fc.property(fc.anything(), contexts, (thrown, ctx) => {
        const line = formatEntry(errorEntry(thrown, ctx));
        expect(line.endsWith('\n')).toBe(true);
        expect(line.slice(0, -1)).not.toContain('\n');
        const parsed = JSON.parse(line);
        expect(parsed).toMatchObject({
          id: ctx.id,
          status: ctx.status,
          method: ctx.method,
          path: ctx.path,
          time: ctx.time.toISOString(),
          level: ctx.status >= 500 ? 'error' : 'warn'
        });
      })
    );
  });

  it('keeps any Error message exactly', () => {
    fc.assert(
      fc.property(fc.string(), contexts, (message, ctx) => {
        expect(JSON.parse(formatEntry(errorEntry(new Error(message), ctx))).message).toBe(message);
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
