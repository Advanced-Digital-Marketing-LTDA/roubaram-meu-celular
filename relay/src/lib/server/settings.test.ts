import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataDir, isSetupKey, origin, smtp } from './settings';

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

describe('smtp', () => {
  const word = fc.stringMatching(/^[a-z0-9]{1,20}$/);
  const valid = fc.record({ SMTP_HOST: word, SMTP_PORT: fc.integer({ min: 1, max: 65_535 }).map(String), SMTP_TLS: fc.constantFrom('implicit', 'starttls'), SMTP_USER: word, SMTP_PASSWORD: fc.string({ minLength: 1 }).filter(text => !text.includes('\0')), SMTP_FROM: word.map(name => `${name}@example.com`) });
  const use = (values: Record<string, string | undefined>) => { for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value); };

  it('reads any server, with nothing filled in for it', async () => {
    await fc.assert(fc.property(valid, values => {
      use(values);
      expect(smtp()).toEqual({ host: values.SMTP_HOST, port: Number(values.SMTP_PORT), tls: values.SMTP_TLS, user: values.SMTP_USER, password: values.SMTP_PASSWORD, from: values.SMTP_FROM });
    }));
  });

  const wrong = fc.oneof(
    fc.tuple(fc.constantFrom('SMTP_HOST', 'SMTP_PORT', 'SMTP_TLS', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'), fc.constantFrom(undefined, '')),
    fc.tuple(fc.constant('SMTP_PORT'), fc.oneof(fc.integer({ max: 0 }).map(String), fc.integer({ min: 65_536 }).map(String), fc.constantFrom('25.5', 'x'))),
    fc.tuple(fc.constant('SMTP_TLS'), fc.constantFrom('none', 'STARTTLS', 'true')),
    fc.tuple(fc.constant('SMTP_FROM'), word)
  );
  it('fails with the name of the one setting that is missing or wrong', async () => {
    await fc.assert(fc.property(valid, wrong, (values, [name, value]) => {
      use({ ...values, [name]: value });
      expect(() => smtp()).toThrow(name);
    }));
  });
});
