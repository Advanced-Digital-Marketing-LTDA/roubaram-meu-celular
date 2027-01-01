import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import * as fc from 'fast-check';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { startSmtpServer, type SmtpOptions } from '../../../test/smtp-server';
import { EmailNotSent, sendEmail } from './email';

const FROM = 'relay@example.com';
const trusted = getCACertificates('default');
let key: string;
let cert: string;

beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
  const files = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', files[0], '-out', files[1]], { stdio: 'pipe' });
  [key, cert] = files.map(file => readFileSync(file, 'utf8'));
  rmSync(dir, { recursive: true });
  setDefaultCACertificates([...trusted, cert]);
});
afterAll(() => setDefaultCACertificates(trusted));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const tls = fc.constantFrom('implicit', 'starttls');
const word = fc.stringMatching(/^[a-z]{1,12}$/);
const recipients = fc.uniqueArray(word.map(name => `${name}@example.com`), { minLength: 1, maxLength: 5 });
const sockets = { numRuns: 25 };

/** Runs the work with the relay set to a mail server that behaves as told. */
async function withServer(options: Pick<SmtpOptions, 'tls'> & Partial<SmtpOptions>, work: (server: Awaited<ReturnType<typeof startSmtpServer>>) => Promise<void>) {
  const login = { user: 'user', password: 'segredo' };
  const server = await startSmtpServer({ key, cert, ...login, ...options });
  const values = { SMTP_HOST: 'localhost', SMTP_PORT: String(server.port), SMTP_TLS: options.tls, SMTP_USER: options.user ?? login.user, SMTP_PASSWORD: options.password ?? login.password, SMTP_FROM: FROM };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
  try {
    await work(server);
  } finally {
    await server.stop();
  }
}

it('gives every recipient the words as written, signed in and with nothing readable on the way', async () => {
  const letters = fc.string({ unit: 'grapheme', minLength: 1, maxLength: 200 }).filter(text => /^[^\p{C}]*\S$/u.test(text));
  await fc.assert(fc.asyncProperty(tls, recipients, word, letters, word, word, async (mode, to, subject, text, user, password) => {
    await withServer({ tls: mode, user, password }, async ({ received, inTheClear }) => {
      expect(await sendEmail({ to, subject, text })).toEqual([]);
      expect(received).toEqual([{ from: FROM, to, subject, text: expect.any(String) }]);
      expect(received[0].text.trimEnd()).toBe(text);
      expect(inTheClear.filter(line => !/^(EHLO|STARTTLS)/.test(line))).toEqual([]);
    });
  }), sockets);
});

it('tells a refusal by the server apart, with its status and without any address', async () => {
  await fc.assert(fc.asyncProperty(tls, recipients, fc.constantFrom('AUTH', 'MAIL', 'RCPT', 'DATA'), fc.integer({ min: 400, max: 599 }), async (mode, to, at, status) => {
    await withServer({ tls: mode, refusal: { at, status } }, async ({ received }) => {
      const error = await sendEmail({ to, subject: 'x', text: 'x' }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(EmailNotSent);
      expect(String(error)).toContain(String(status));
      for (const secret of [...to, FROM, 'segredo']) expect((error as Error).stack).not.toContain(secret);
      expect(received).toEqual([]);
    });
  }), sockets);
});

it('gives one refusal for each recipient the server will not take, and the others their email', async () => {
  const mixed = recipients.filter(to => to.length > 1).chain(to => fc.tuple(fc.constant(to), fc.integer({ min: 1, max: to.length - 1 })));
  await fc.assert(fc.asyncProperty(tls, mixed, async (mode, [to, count]) => {
    const refused = to.slice(0, count);
    await withServer({ tls: mode, refusal: { at: 'RCPT', status: 550, recipients: refused } }, async ({ received }) => {
      const refusals = await sendEmail({ to, subject: 'x', text: 'x' });
      expect(refusals).toHaveLength(count);
      for (const refusal of refusals) {
        expect(refusal).toBeInstanceOf(EmailNotSent);
        for (const address of to) expect(refusal.stack).not.toContain(address);
      }
      expect(received.map(email => email.to)).toEqual([to.slice(count)]);
    });
  }), sockets);
});

it.each(['implicit', 'starttls'] as const)('does not call it a refusal when a server with %s TLS ends without an answer, and waits less than the page does', async mode => {
  const original = AbortSignal.timeout.bind(AbortSignal);
  const wait = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => original(300));
  for (const [ending, reason] of [['silent', 'EABORT'], ['hang up', 'ECONNECTION']] as const) {
    await withServer({ tls: mode, ending }, async () => {
      const error = await sendEmail({ to: ['a@example.com'], subject: 'x', text: 'x' }).catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(EmailNotSent);
      expect(String(error)).toContain(reason);
    });
  }
  // The page gives up after 20 seconds.
  for (const [limit] of wait.mock.calls) expect(limit).toBeLessThan(20_000);
});

it('knows that nothing was sent when no server is there', async () => {
  const attempt = () => sendEmail({ to: ['a@example.com'], subject: 'x', text: 'x' }).catch((reason: unknown) => reason);
  await withServer({ tls: 'implicit' }, async server => {
    await server.stop();
    for (const [host, reason] of [['localhost', 'ECONNREFUSED'], ['missing.invalid', 'EDNS']]) {
      vi.stubEnv('SMTP_HOST', host);
      const error = await attempt();
      expect(error).toBeInstanceOf(EmailNotSent);
      expect(String(error)).toContain(reason);
    }
  });
});

it('sends no email to a server that offers no sign-in', async () => {
  for (const mode of ['implicit', 'starttls'] as const) {
    await withServer({ tls: mode, isOpen: true }, async ({ received }) => {
      await expect(sendEmail({ to: ['a@example.com'], subject: 'x', text: 'x' })).rejects.toThrow(EmailNotSent);
      expect(received).toEqual([]);
    });
  }
});

it('sends neither password nor email to a server that offers no encryption or whose certificate is not trusted', async () => {
  const attempt = (options: Parameters<typeof withServer>[0]) =>
    withServer(options, async ({ received, inTheClear }) => {
      await expect(sendEmail({ to: ['a@example.com'], subject: 'x', text: 'x' })).rejects.toThrow(EmailNotSent);
      expect(received).toEqual([]);
      expect(inTheClear.filter(line => /^(AUTH|MAIL|RCPT|DATA)/.test(line))).toEqual([]);
    });
  await attempt({ tls: 'starttls', isPlain: true });
  setDefaultCACertificates(trusted);
  try {
    for (const mode of ['implicit', 'starttls'] as const) await attempt({ tls: mode });
  } finally {
    setDefaultCACertificates([...trusted, cert]);
  }
});
