import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataDir, isSetupKey, origin } from './settings';

afterEach(() => vi.unstubAllEnvs());

const KEY = 'k'.repeat(32);

describe('isSetupKey', () => {
  it('accepts only the exact key', async () => {
    vi.stubEnv('SETUP_KEY', KEY);
    expect(isSetupKey(KEY)).toBe(true);
    await fc.assert(fc.property(fc.string(), given => isSetupKey(given) === (given === KEY)));
    expect(isSetupKey(KEY + 'k')).toBe(false);
  });

  it.each([undefined, null, 5, {}])('refuses %s, which is not text', given => {
    vi.stubEnv('SETUP_KEY', KEY);
    expect(isSetupKey(given)).toBe(false);
  });

  it.each([undefined, '', 'k'.repeat(31)])('fails when SETUP_KEY is %s', value => {
    vi.stubEnv('SETUP_KEY', value);
    expect(() => isSetupKey(value)).toThrow('SETUP_KEY');
  });
});

describe('dataDir', () => {
  it('gives the configured folder', () => {
    vi.stubEnv('DATA_DIR', '/data');
    expect(dataDir()).toBe('/data');
  });

  it.each([undefined, ''])('fails when DATA_DIR is %s', value => {
    vi.stubEnv('DATA_DIR', value);
    expect(() => dataDir()).toThrow('DATA_DIR');
  });
});

describe('origin', () => {
  it('gives the public address without a path', () => {
    vi.stubEnv('ORIGIN', 'https://relay.example/');
    expect(origin()).toBe('https://relay.example');
  });

  it('takes http for a relay on this machine', () => {
    vi.stubEnv('ORIGIN', 'http://127.0.0.1:4330');
    expect(origin()).toBe('http://127.0.0.1:4330');
  });

  it.each([undefined, '', 'relay.example', 'javascript:x', 'ftp://relay.example', 'xhttp://relay.example'])('fails when ORIGIN is %s', value => {
    vi.stubEnv('ORIGIN', value);
    expect(() => origin()).toThrow('ORIGIN must be the public http or https address of the relay');
  });
});
