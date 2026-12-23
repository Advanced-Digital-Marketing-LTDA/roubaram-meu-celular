import type { Cookies } from '@sveltejs/kit';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { database } from '#lib/server/database.js';
import { hashPassword } from '#lib/server/passwords.js';
import { saveOwner } from '#lib/server/people.js';
import { savePassword } from '#lib/server/signin.js';
import { sendSms, SmsRefused } from '#lib/server/sms.js';
import { useDatabase } from '../../test/relay.js';
import { actions, load } from './+page.server';

vi.mock('#lib/server/sms.js', async importOriginal => ({ ...(await importOriginal<object>()), sendSms: vi.fn() }));
const sms = vi.mocked(sendSms);
const OWNER = '+5511900000001';
const CONTACT = '+5511900000002';
const PASSWORD = 'segredo longo';
const person = (name: string, phone: string) => ({ name, phone, whatsapp: null, email: 'a@example.com' });
useDatabase();
let jar: Map<string, string>;
let setCookie: ReturnType<typeof vi.fn>;
const dropCookie = vi.fn((name: string) => jar.delete(name));
let write: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  vi.stubEnv('ADDRESS_HEADER', 'x-forwarded-for');
  vi.stubEnv('TWILIO_ACCOUNT_SID', 'x');
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'x');
  vi.stubEnv('TWILIO_FROM_NUMBER', 'x');
  const db = database();
  const ownerId = saveOwner(db, person('Ana', OWNER), person('Caio', CONTACT), 1);
  savePassword(db, ownerId, await hashPassword(PASSWORD));
  db.prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', ?, 'k', 1)").run(ownerId);
});
beforeEach(() => {
  jar = new Map();
  setCookie = vi.fn((name: string, value: string) => jar.set(name, value));
  sms.mockReset();
  write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  write.mockClear();
  database().exec('DELETE FROM sign_in_codes; DELETE FROM password_tries; DELETE FROM sessions; DELETE FROM commands');
});
afterAll(() => vi.restoreAllMocks());

const cookies = () => ({ get: (name: string) => jar.get(name), set: setCookie, delete: dropCookie }) as unknown as Cookies;
type Action = keyof typeof actions;
function submit(action: Action, fields: Record<string, string | File> = {}, address = '203.0.113.7') {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  const url = new URL(`https://relay.example/?/${action}`);
  const { [action]: run } = actions;
  return Promise.resolve().then(() => run({ request: new Request(url, { method: 'POST', body }), url, cookies: cookies(), getClientAddress: () => address } as Parameters<typeof actions.owner>[0]));
}
const setHeaders = vi.fn();
const shown = () => load({ cookies: cookies(), setHeaders }).signedIn;
const logs = () => write.mock.calls.map((call: unknown[]) => JSON.parse(String(call[0])));
const goesHome = { status: 303, location: '/' };
const signInOwner = () => expect(submit('owner', { phone: '+55 11 90000-0001', password: PASSWORD })).rejects.toMatchObject(goesHome);
const sentCode = () => String(/codigo e (\d{6})\./.exec(String(sms.mock.calls.at(-1)))?.[1]);

async function signInContact() {
  const result = await submit('code', { phone: CONTACT }) as { codeId: string };
  const code = sentCode();
  await expect(submit('contact', { phone: CONTACT, codeId: result.codeId, code: `${code.slice(0, 3)} ${code.slice(3)}` })).rejects.toMatchObject(goesHome);
}

it('shows nobody signed in to a visitor, and keeps the page out of every cache', () => {
  expect(shown()).toBeNull();
  jar.set('rmc-session', 'other');
  expect(shown()).toBeNull();
  expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'private, no-store' });
});

it('signs the owner in by password, who can say it was stolen but not stop', async () => {
  await signInOwner();
  expect(setCookie).toHaveBeenCalledWith('rmc-session', expect.any(String), { path: '/', maxAge: 43_200, sameSite: 'lax' });
  expect(shown()).toMatchObject({ role: 'owner', phones: [{ phoneId: 'p1', command: null }] });
  await expect(submit('stolen', { phoneId: 'p1' })).rejects.toMatchObject(goesHome);
  await expect(submit('stop', { phoneId: 'p1' })).rejects.toMatchObject({ status: 403 });
  expect(shown()).toMatchObject({ phones: [{ command: 'stolen', receivedAt: null }] });
  expect(sms).not.toHaveBeenCalled();
});

it('signs the contact in with the code from the SMS, who can also stop', async () => {
  await signInContact();
  expect(sms).toHaveBeenCalledExactlyOnceWith(CONTACT, expect.any(String));
  expect(shown()).toMatchObject({ role: 'contact', phones: [{ phoneId: 'p1' }] });
  await expect(submit('stop', { phoneId: 'p1' })).rejects.toMatchObject(goesHome);
  expect(shown()).toMatchObject({ phones: [{ command: 'stop' }] });
});

it('signs out here and on the relay', async () => {
  await signInOwner();
  const token = String(jar.get('rmc-session'));
  await expect(submit('signOut')).rejects.toMatchObject(goesHome);
  expect(jar.size).toBe(0);
  expect(dropCookie).toHaveBeenCalledWith('rmc-session', { path: '/' });
  jar.set('rmc-session', token);
  expect(shown()).toBeNull();
  jar.clear();
  await expect(submit('signOut')).rejects.toMatchObject(goesHome);
});

it.each([
  ['owner', { phone: '11900000001', password: PASSWORD }, 400, { form: 'owner', problem: 'number', phone: '11900000001' }],
  ['owner', { phone: OWNER, password: 'outra senha' }, 403, { form: 'owner', problem: 'password', phone: OWNER }],
  ['code', { phone: new File(['x'], 'x') }, 400, { form: 'contact', problem: 'number', phone: '' }],
  ['contact', { phone: CONTACT, codeId: 'none', code: '123456' }, 403, { form: 'contact', problem: 'code', phone: CONTACT, codeId: 'none' }],
  ['stolen', { phoneId: 'p1' }, 401, { form: null, problem: 'signedOut', phone: '' }],
  ['stop', { phoneId: 'p1' }, 401, { form: null, problem: 'signedOut', phone: '' }]
] as const)('refuses %s with %j, and logs it without what was typed', async (action, fields, status, data) => {
  expect(await submit(action, fields)).toMatchObject({ status, data });
  expect(logs()).toEqual([expect.objectContaining({ status, path: '/', name: 'Refusal', message: expect.stringMatching(/\w/) })]);
  expect(JSON.stringify(logs())).not.toMatch(/1190000000|senha|segredo|123456/);
  expect(setCookie).not.toHaveBeenCalled();
  expect(shown()).toBeNull();
});

it('says when a number has tried too many passwords from one IPv6 network, whichever address each came from', async () => {
  for (let index = 0; index < 10; index += 1) await submit('owner', { phone: OWNER, password: 'curta' }, `2001:db8:1:2::${index}`);
  expect(await submit('owner', { phone: OWNER, password: PASSWORD }, '2001:db8:1:2::ff')).toMatchObject({ status: 429, data: { problem: 'tooManyTries' } });
  expect(logs().at(-1)).toMatchObject({ status: 429, message: 'Too many wrong passwords for this number from this network' });
  await expect(submit('owner', { phone: OWNER, password: PASSWORD }, '198.51.100.9')).rejects.toMatchObject(goesHome);
});

it('answers alike for a number that is no contact, and sends it nothing', async () => {
  for (const phone of [CONTACT, '+5511900000009']) {
    expect(await submit('code', { phone })).toEqual({ form: 'contact', phone, codeId: expect.any(String), problem: undefined, errorId: undefined });
    expect(await submit('code', { phone })).toMatchObject({ status: 429, data: { problem: 'tooSoon', phone } });
    expect(logs().at(-1)).toMatchObject({ status: 429, message: 'Too many sign-in codes in a minute' });
  }
  expect(sms).toHaveBeenCalledOnce();
  await submit('code', { phone: CONTACT }, '198.51.100.9');
  expect(sms).toHaveBeenCalledTimes(2);
});

it('says when a number has had its codes for the hour', async () => {
  for (let index = 0; index < 20; index += 1) await submit('code', { phone: CONTACT }, `198.51.100.${index}`);
  expect(await submit('code', { phone: CONTACT })).toMatchObject({ status: 429, data: { problem: 'tooManyCodes', phone: CONTACT } });
  expect(logs().at(-1)).toMatchObject({ status: 429, message: 'Too many sign-in codes for this number from all networks' });
});

it('logs an SMS that Twilio refused, and lets the contact ask again at once', async () => {
  sms.mockRejectedValueOnce(new SmsRefused('Twilio refused it'));
  const result = await submit('code', { phone: CONTACT });
  expect(result).toMatchObject({ status: 502, data: { form: 'contact', problem: 'notSent', phone: CONTACT, codeId: undefined } });
  expect(logs()).toEqual([expect.objectContaining({ level: 'error', kind: 'app', status: 502, message: 'Twilio refused it', id: (result as { data: { errorId: string } }).data.errorId })]);
  await signInContact();
});

it('keeps the code when Twilio gave no answer, because the SMS may arrive', async () => {
  sms.mockRejectedValueOnce(new Error('Twilio gave no answer'));
  const result = await submit('code', { phone: CONTACT }) as unknown as { status: number; data: { codeId: string } };
  expect(result).toMatchObject({ status: 502, data: { problem: 'unconfirmed', codeId: expect.any(String), errorId: logs()[0].id } });
  expect(await submit('code', { phone: CONTACT })).toMatchObject({ status: 429 });
  await expect(submit('contact', { phone: CONTACT, codeId: result.data.codeId, code: sentCode() })).rejects.toMatchObject(goesHome);
});

it('fails alike for every number while the relay has no SMS settings, and uses up no code', async () => {
  vi.stubEnv('TWILIO_AUTH_TOKEN', '');
  await expect(submit('code', { phone: CONTACT })).rejects.toThrow('TWILIO_AUTH_TOKEN must be set');
  await expect(submit('code', { phone: '+5511900000009' })).rejects.toThrow('TWILIO_AUTH_TOKEN must be set');
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'x');
  await signInContact();
});

it('logs why the SMS failed even if the code cannot be dropped', async () => {
  sms.mockRejectedValueOnce(new SmsRefused('Twilio refused it'));
  database().exec("CREATE TRIGGER stop BEFORE DELETE ON sign_in_codes BEGIN SELECT RAISE(ABORT, 'disk problem'); END");
  try {
    await expect(submit('code', { phone: CONTACT })).rejects.toThrow('disk problem');
  } finally {
    database().exec('DROP TRIGGER stop');
  }
  expect(logs()).toEqual([expect.objectContaining({ message: 'Twilio refused it' })]);
});
