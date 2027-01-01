import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { sha256Hex } from '#lib/server/signatures.js';
import { qrPath } from '#lib/server/qr.js';
import { personWith, startSession } from '#lib/server/sessions.js';
import { ownerWith } from '#lib/server/signin.js';
import { actions } from './+page.server';

const KEY = 'k'.repeat(32);
const typed = {
  setupKey: KEY, ownerPassword: 'segredo longo',
  ownerName: 'Ana', ownerPhone: '+5511900000001', ownerWhatsapp: '', ownerEmail: 'ana@example.com', ownerOtherEmails: 'ana2@example.com',
  contactName: 'Caio', contactPhone: '+5511900000002', contactWhatsapp: '+5511900000003', contactEmail: 'caio@example.com'
};
const noContact = { contactName: ' ', contactPhone: '', contactWhatsapp: '', contactEmail: '' };
const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
let write: ReturnType<typeof vi.spyOn>;

beforeAll(() => {
  vi.stubEnv('DATA_DIR', dir);
  vi.stubEnv('SETUP_KEY', KEY);
  vi.stubEnv('ORIGIN', 'https://relay.example');
  vi.stubEnv('ADDRESS_HEADER', 'x-forwarded-for');
  vi.stubEnv('SMTP_HOST', 'mail.example.com');
  vi.stubEnv('SMTP_PORT', '465');
  vi.stubEnv('SMTP_TLS', 'implicit');
  vi.stubEnv('SMTP_USER', 'user');
  vi.stubEnv('SMTP_PASSWORD', 'password');
  vi.stubEnv('SMTP_FROM', 'relay@example.com');
});
beforeEach(() => { write = vi.spyOn(process.stderr, 'write').mockReturnValue(true); });
afterEach(() => vi.restoreAllMocks());
afterAll(() => {
  database().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

function submit(fields: Record<string, string | File>, getClientAddress = () => '203.0.113.7') {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  const url = new URL('https://host-header.example/parear');
  return actions.default({ request: new Request(url, { method: 'POST', body }), url, getClientAddress } as Parameters<typeof actions.default>[0]);
}
const rows = (table: string) => database().prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row }));
const logs = () => write.mock.calls.map((call: unknown[]) => JSON.parse(String(call[0])));

it('refuses a wrong setup key, stores nothing and never sends the key or the password back', async () => {
  const result = await submit({ ...typed, setupKey: 'wrong', contactPhone: '1' });
  const values: Partial<typeof typed> = { ...typed, contactPhone: '1' };
  delete values.setupKey;
  delete values.ownerPassword;
  expect(result).toMatchObject({ status: 403, data: { wrongKey: true, invalid: [], values } });
  expect(JSON.stringify(result)).not.toMatch(/wrong"|segredo/);
  expect(rows('owners')).toEqual([]);
  expect(logs()).toEqual([expect.objectContaining({ status: 403, path: '/parear', message: 'Setup key is wrong' })]);
});

it.each([
  ['ORIGIN', 'https://relay.example'],
  // Found here, not when someone signs in during a theft.
  ['ADDRESS_HEADER', 'x-forwarded-for'],
  ['SMTP_PASSWORD', 'password']
])('stores nothing when %s is missing', async (name, value) => {
  vi.stubEnv(name, undefined);
  try {
    await expect(submit(typed)).rejects.toThrow(name);
  } finally {
    vi.stubEnv(name, value);
  }
  expect(rows('owners')).toEqual([]);
  expect(rows('pairing_codes')).toEqual([]);
});

it.each([
  { problem: 'XFF_DEPTH', getClientAddress: () => { throw new Error('XFF_DEPTH is 2, but only found 1 addresses'); } },
  { problem: 'not an IP address', getClientAddress: () => 'unknown' }
])("stores nothing when a visitor's address gives the error $problem, because nobody could sign in", async ({ problem, getClientAddress }) => {
  await expect(submit(typed, getClientAddress)).rejects.toThrow(problem);
  expect(rows('owners')).toEqual([]);
});

it('names every wrong field of both people, stores nothing and logs no personal data', async () => {
  const result = await submit({ ...typed, ownerEmail: 'secret', contactPhone: '1234' });
  expect(result).toMatchObject({ status: 400, data: { wrongKey: false, invalid: ['ownerEmail', 'contactPhone'], values: { ownerEmail: 'secret', contactPhone: '1234' } } });
  expect(JSON.stringify(result)).not.toContain('segredo');
  expect(rows('owners')).toEqual([]);
  expect(logs()).toEqual([expect.objectContaining({ status: 400, message: 'Form is not valid: ownerEmail, contactPhone' })]);
});

it('refuses a contact with the number of the owner, whose sign-in codes a thief would get', async () => {
  expect(await submit({ ...typed, contactPhone: '+55 11 90000-0001' })).toMatchObject({ status: 400, data: { invalid: ['contactPhone'] } });
  expect(rows('owners')).toEqual([]);
});

it('refuses a contact with the main email of the owner, whose codes a thief would get', async () => {
  for (const contactEmail of [typed.ownerEmail, typed.ownerEmail.toUpperCase()]) expect(await submit({ ...typed, contactEmail })).toMatchObject({ status: 400, data: { invalid: ['contactEmail'] } });
  expect(rows('owners')).toEqual([]);
});

it('needs somebody who can stop: a contact, or an owner with another email', async () => {
  expect(await submit({ ...typed, ...noContact, ownerOtherEmails: '' })).toMatchObject({ status: 400, data: { invalid: ['ownerOtherEmails'] } });
  expect(await submit({ ...typed, ownerOtherEmails: typed.ownerEmail })).toMatchObject({ status: 400, data: { invalid: ['ownerOtherEmails'], values: { ownerOtherEmails: typed.ownerEmail } } });
  expect(rows('owners')).toEqual([]);
});

it.each(['contactName', 'contactPhone', 'contactWhatsapp', 'contactEmail'] as const)('refuses a contact of whom only %s is filled in', async field => {
  const result = await submit({ ...typed, ...noContact, ...Object.fromEntries(Object.entries(typed).filter(([name]) => name === field)) });
  expect(result).toMatchObject({ status: 400 });
  expect((result as { data: { invalid: string[] } }).data.invalid).not.toContain(field);
  expect(rows('owners')).toEqual([]);
});

it.each(['ownerPhone', 'contactPhone', 'ownerWhatsapp', 'contactWhatsapp', 'ownerPassword'])('refuses a form where only %s is wrong', async field => {
  expect(await submit({ ...typed, [field]: '1234' })).toMatchObject({ status: 400, data: { invalid: [field] } });
  expect(rows('owners')).toEqual([]);
});

it('refuses a form with a missing field or a file in place of text', async () => {
  const { ownerName, ...rest } = typed;
  expect(await submit({ ...rest, ownerEmail: new File(['x'], 'x') })).toMatchObject({ status: 400, data: { invalid: ['ownerName', 'ownerEmail'], values: { ownerName: '', ownerEmail: '' } } });
});

it('stores both people and gives a QR code that opens this relay with the new code', async () => {
  const result = await submit(typed) as { link: string; qr: unknown };
  const [owner] = rows('owners');
  expect(owner).toMatchObject({ name: 'Ana', phone: '+5511900000001', whatsapp: null, email: 'ana@example.com' });
  expect(rows('contacts')).toEqual([expect.objectContaining({ owner_id: owner.id, name: 'Caio', phone: '+5511900000002', whatsapp: '+5511900000003', email: 'caio@example.com' })]);
  const [page, code] = result.link.split('#');
  expect(page).toBe('https://relay.example/parear');
  const [stored] = rows('pairing_codes');
  expect(stored).toMatchObject({ code_hash: sha256Hex(code), owner_id: owner.id });
  expect(Math.abs(Number(stored.expires_at) - Date.now() - 600_000)).toBeLessThan(60_000);
  expect(result.qr).toEqual(qrPath(result.link));
  expect(JSON.stringify(result)).not.toContain('segredo');
  expect(await ownerWith(database(), { phone: '+5511900000001', password: 'segredo longo' }, { network: '203.0.113.7', now: Date.now() })).toEqual({ role: 'owner', ownerId: owner.id });
  expect(logs()).toEqual([]);
});

it('stores an owner without a contact, and one without another email, and gives both a QR code', async () => {
  const stored = () => [rows('contacts').length, rows('owner_other_emails').map(row => row.email)];
  for (const [change, expected] of [[noContact, [0, ['ana2@example.com']]], [{ ownerOtherEmails: '' }, [1, []]], [{}, [1, ['ana2@example.com']]]] as const) {
    expect(await submit({ ...typed, ...change })).toHaveProperty('qr');
    expect(stored()).toEqual(expected);
  }
});

it('refuses another email for a contact who already helps another owner, whose phones it would open', async () => {
  const one = { ...typed, ownerPhone: '+5511900000006', contactPhone: '+5511900000005' };
  const other = { ...one, ownerPhone: '+5511900000007' };
  await submit(one);
  const before = rows('contacts');
  expect(await submit({ ...other, contactEmail: 'outro@example.com' })).toMatchObject({ status: 400, data: { invalid: ['contactEmail'] } });
  expect(rows('contacts')).toEqual(before);
  expect(await submit({ ...one, contactEmail: 'novo@example.com' })).toHaveProperty('qr');
  expect(await submit({ ...other, contactEmail: 'NOVO@example.com' })).toHaveProperty('qr');
});

it('keeps nothing when the code cannot be stored, neither a new owner nor a new password', async () => {
  const before = rows('owners');
  database().exec("CREATE TRIGGER stop BEFORE INSERT ON pairing_codes BEGIN SELECT RAISE(ABORT, 'disk problem'); END");
  try {
    for (const change of [{ ownerPhone: '+5511900000009' }, { ownerPassword: 'senha bem nova' }]) {
      await expect(submit({ ...typed, ...change })).rejects.toThrow('disk problem');
    }
  } finally {
    database().exec('DROP TRIGGER stop');
  }
  expect(rows('owners')).toEqual(before);
  expect(await ownerWith(database(), { phone: typed.ownerPhone, password: typed.ownerPassword }, { network: '203.0.113.7', now: Date.now() })).toMatchObject({ role: 'owner' });
});

it('sets the password again when the form is sent again, and signs the owner out', async () => {
  await submit(typed);
  const now = Date.now();
  const signIn = (password: string) => ownerWith(database(), { phone: typed.ownerPhone, password }, { network: '203.0.113.7', now });
  const owner = await signIn(typed.ownerPassword);
  const session = startSession(database(), owner as Parameters<typeof startSession>[1], now);
  expect(personWith(database(), session, now)).toEqual(owner);
  await submit({ ...typed, ownerPassword: 'senha bem nova' });
  expect(personWith(database(), session, now)).toBeNull();
  expect(await signIn(typed.ownerPassword)).toBe('wrong');
  expect(await signIn('senha bem nova')).toEqual(owner);
});
