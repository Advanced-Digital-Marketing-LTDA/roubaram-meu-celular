import type { Cookies } from '@sveltejs/kit';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { newCode, type NewCode } from '#lib/server/codes.js';
import { database } from '#lib/server/database.js';
import { hashPassword } from '#lib/server/passwords.js';
import { EmailNotSent, sendEmail } from '#lib/server/email.js';
import { saveOtherEmails, saveOwner } from '#lib/server/people.js';
import { savePassword } from '#lib/server/signin.js';
import { useDatabase } from '../../test/relay.js';
import { actions, load } from './+page.server';

vi.mock('#lib/server/email.js', async importOriginal => ({ ...(await importOriginal<object>()), sendEmail: vi.fn() }));
const email = vi.mocked(sendEmail);
const OWNER = '+5511900000001';
const CONTACT = '+5511900000002';
const PASSWORD = 'segredo longo';
const OTHER_EMAIL = 'outro@example.com';
const SMTP = { SMTP_HOST: 'mail.example.com', SMTP_PORT: '465', SMTP_TLS: 'implicit', SMTP_USER: 'x', SMTP_PASSWORD: 'x', SMTP_FROM: 'relay@example.com' };
const person = (name: string, phone: string) => ({ name, phone, whatsapp: null, email: `${name}@example.com` });
useDatabase();
let jar: Map<string, string>;
let setCookie: ReturnType<typeof vi.fn>;
const dropCookie = vi.fn((name: string) => jar.delete(name));
let write: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  vi.stubEnv('ADDRESS_HEADER', 'x-forwarded-for');
  for (const [name, value] of Object.entries(SMTP)) vi.stubEnv(name, value);
  const db = database();
  const ownerId = saveOwner(db, person('Ana', OWNER), person('Caio', CONTACT), 1);
  saveOtherEmails(db, ownerId, [OTHER_EMAIL]);
  savePassword(db, ownerId, await hashPassword(PASSWORD));
  db.prepare("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', ?, 'k', 1)").run(ownerId);
});
beforeEach(() => {
  jar = new Map();
  setCookie = vi.fn((name: string, value: string) => jar.set(name, value));
  email.mockReset().mockResolvedValue([]);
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
const sentCode = () => String(/\d{6}/.exec(String(email.mock.calls.at(-1)?.[0].text))?.[0]);
const sentTo = () => email.mock.calls.map(([{ to }]) => to);
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

async function signInContact() {
  const result = await submit('code', { phone: CONTACT }) as { codeId: string };
  const code = sentCode();
  await expect(submit('contact', { phone: CONTACT, codeId: result.codeId, code: spaced(code) })).rejects.toMatchObject(goesHome);
}

it('shows nobody signed in to a visitor, and keeps the page out of every cache', () => {
  expect(shown()).toBeNull();
  jar.set('rmc-session', 'other');
  expect(shown()).toBeNull();
  expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'private, no-store' });
});

it('signs the owner in by password, who can say it was stolen but not stop with that alone', async () => {
  await signInOwner();
  expect(setCookie).toHaveBeenCalledWith('rmc-session', expect.any(String), { path: '/', maxAge: 43_200, sameSite: 'lax' });
  expect(shown()).toMatchObject({ role: 'owner', phones: [{ phoneId: 'p1', command: null }] });
  await expect(submit('stolen', { phoneId: 'p1' })).rejects.toMatchObject(goesHome);
  await expect(submit('stop', { phoneId: 'p1' })).rejects.toMatchObject({ status: 403 });
  expect(shown()).toMatchObject({ phones: [{ command: 'stolen', receivedAt: null }] });
  expect(email).not.toHaveBeenCalled();
});

it('signs the contact in with the code from the email, who can also stop', async () => {
  await signInContact();
  expect(sentTo()).toEqual([['Caio@example.com']]);
  expect(shown()).toMatchObject({ role: 'contact', phones: [{ phoneId: 'p1' }] });
  await expect(submit('stop', { phoneId: 'p1' })).rejects.toMatchObject(goesHome);
  expect(shown()).toMatchObject({ phones: [{ command: 'stop' }] });
});

it('signs the owner in with the code from their other email, and answers alike for a number without one', async () => {
  for (const phone of [OWNER, CONTACT]) expect(await submit('ownerCode', { phone })).toMatchObject({ form: 'ownerCode', phone, codeId: expect.any(String), problem: undefined });
  expect(sentTo()).toEqual([[OTHER_EMAIL]]);
  database().exec('DELETE FROM sign_in_codes');
  const { codeId } = (await submit('ownerCode', { phone: OWNER })) as { codeId: string };
  // A code for the owner signs nobody in as the contact.
  expect(await submit('contact', { phone: OWNER, codeId, code: sentCode() })).toMatchObject({ status: 403, data: { form: 'contact' } });
  await expect(submit('ownerEnter', { phone: OWNER, codeId, code: spaced(sentCode()) })).rejects.toMatchObject(goesHome);
  expect(shown()).toMatchObject({ role: 'owner', phones: [{ phoneId: 'p1' }] });
});

/** Signs the owner in and asks for a code to stop. */
async function askToStop() {
  await signInOwner();
  const asked = (await submit('askStop', { phoneId: 'p1' })) as { codeId: string };
  expect(asked).toMatchObject({ form: 'stop', phoneId: 'p1', codeId: expect.any(String), problem: undefined });
  return { phoneId: 'p1', codeId: asked.codeId, code: sentCode(), password: PASSWORD };
}
const commands = () => database().prepare('SELECT command, role FROM commands').all().map(row => ({ ...row }));

it('stops for the owner only with both the password and the code from their other email', async () => {
  const right = await askToStop();
  expect(sentTo()).toEqual([[OTHER_EMAIL]]);
  expect(await submit('ownerStop', { ...right, password: 'outra senha' })).toMatchObject({ status: 403, data: { form: 'stop', problem: 'stopPassword', phoneId: 'p1', codeId: right.codeId } });
  const wrongCode = right.code === '000000' ? '000001' : '000000';
  expect(await submit('ownerStop', { ...right, code: wrongCode })).toMatchObject({ status: 403, data: { form: 'stop', problem: 'code', phoneId: 'p1', codeId: right.codeId } });
  expect(JSON.stringify(logs())).not.toMatch(/senha|segredo/);
  expect(commands()).toEqual([]);
  await expect(submit('ownerStop', { ...right, code: spaced(right.code) })).rejects.toMatchObject(goesHome);
  expect(commands()).toEqual([{ command: 'stop', role: 'owner' }]);
  expect(await submit('ownerStop', right)).toMatchObject({ status: 403, data: { problem: 'code' } });
  expect(commands()).toHaveLength(1);
});

it('does not stop with a code sent to another owner', async () => {
  const other = '+5511900000008';
  saveOtherEmails(database(), saveOwner(database(), person('Bia', other), null, 1), ['bia2@example.com']);
  const right = await askToStop();
  const theirs = newCode(database(), { phone: other, purpose: 'stop' }, { network: 'x', now: Date.now() }) as NewCode;
  expect(await submit('ownerStop', { ...right, codeId: theirs.id, code: theirs.code })).toMatchObject({ status: 403, data: { problem: 'code' } });
  expect(commands()).toEqual([]);
});

it('stops guessing at the password for a stop, as it does at the sign-in', async () => {
  const right = await askToStop();
  for (let index = 0; index < 10; index += 1) await submit('ownerStop', { ...right, password: 'outra senha' });
  expect(await submit('ownerStop', right)).toMatchObject({ status: 429, data: { form: 'stop', problem: 'tooManyTries' } });
  expect(commands()).toEqual([]);
});

it('asks for a stop only for a signed-in owner who has another email', async () => {
  await signInContact();
  email.mockClear();
  for (const action of ['askStop', 'ownerStop'] as const) expect(await submit(action, { phoneId: 'p1' })).toMatchObject({ status: 401, data: { problem: 'signedOut' } });
  await signInOwner();
  const [{ id }] = database().prepare('SELECT id FROM owners WHERE phone = ?').all(OWNER);
  saveOtherEmails(database(), String(id), []);
  try {
    expect(shown()).toMatchObject({ canStop: false });
    await expect(submit('askStop', { phoneId: 'p1' })).rejects.toMatchObject({ status: 403 });
  } finally {
    saveOtherEmails(database(), String(id), [OTHER_EMAIL]);
  }
  expect(shown()).toMatchObject({ canStop: true });
  expect(email).not.toHaveBeenCalled();
});

it('logs each address the mail server refused, and still takes the code that reached another', async () => {
  email.mockResolvedValueOnce([new EmailNotSent('first'), new EmailNotSent('second')]);
  const { codeId } = (await submit('ownerCode', { phone: OWNER })) as { codeId: string };
  expect(logs()).toEqual(['first', 'second'].map(message => expect.objectContaining({ level: 'error', status: 502, message })));
  await expect(submit('ownerEnter', { phone: OWNER, codeId, code: sentCode() })).rejects.toMatchObject(goesHome);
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
  ['ownerCode', { phone: '11900000001' }, 400, { form: 'ownerCode', problem: 'number', phone: '11900000001' }],
  ['ownerEnter', { phone: OWNER, codeId: 'none', code: '123456' }, 403, { form: 'ownerCode', problem: 'code', phone: OWNER, codeId: 'none' }],
  ['askStop', { phoneId: 'p1' }, 401, { form: null, problem: 'signedOut', phone: '' }],
  ['ownerStop', { phoneId: 'p1', password: PASSWORD }, 401, { form: null, problem: 'signedOut', phone: '' }],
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
    expect(await submit('code', { phone })).toEqual({ form: 'contact', phone, phoneId: undefined, codeId: expect.any(String), askedAt: expect.any(Number), problem: undefined, errorId: undefined });
    expect(await submit('code', { phone })).toMatchObject({ status: 429, data: { problem: 'tooSoon', phone } });
    expect(logs().at(-1)).toMatchObject({ status: 429, message: 'Too many sign-in codes in a minute' });
  }
  expect(email).toHaveBeenCalledOnce();
  await submit('code', { phone: CONTACT }, '198.51.100.9');
  expect(email).toHaveBeenCalledTimes(2);
});

it('says when a number has had its codes for the hour', async () => {
  for (let index = 0; index < 20; index += 1) await submit('code', { phone: CONTACT }, `198.51.100.${index}`);
  expect(await submit('code', { phone: CONTACT })).toMatchObject({ status: 429, data: { problem: 'tooManyCodes', phone: CONTACT } });
  expect(logs().at(-1)).toMatchObject({ status: 429, message: 'Too many sign-in codes for this number from all networks' });
});

it('logs an email the mail server refused, and lets the contact ask again at once', async () => {
  email.mockRejectedValueOnce(new EmailNotSent('The server refused it'));
  const result = await submit('code', { phone: CONTACT });
  expect(result).toMatchObject({ status: 502, data: { form: 'contact', problem: 'notSent', phone: CONTACT, codeId: undefined } });
  expect(logs()).toEqual([expect.objectContaining({ level: 'error', kind: 'app', status: 502, message: 'The server refused it', id: (result as { data: { errorId: string } }).data.errorId })]);
  await signInContact();
});

it('keeps the code when the mail server gave no answer, because the email may arrive', async () => {
  email.mockRejectedValueOnce(new Error('No answer'));
  const result = await submit('code', { phone: CONTACT }) as unknown as { status: number; data: { codeId: string } };
  expect(result).toMatchObject({ status: 502, data: { problem: 'unconfirmed', codeId: expect.any(String), errorId: logs()[0].id } });
  expect(await submit('code', { phone: CONTACT })).toMatchObject({ status: 429 });
  await expect(submit('contact', { phone: CONTACT, codeId: result.data.codeId, code: sentCode() })).rejects.toMatchObject(goesHome);
});

it('fails alike for every number while the relay has no mail settings, and uses up no code', async () => {
  vi.stubEnv('SMTP_PASSWORD', '');
  await expect(submit('code', { phone: CONTACT })).rejects.toThrow('SMTP_PASSWORD must be set');
  await expect(submit('code', { phone: '+5511900000009' })).rejects.toThrow('SMTP_PASSWORD must be set');
  vi.stubEnv('SMTP_PASSWORD', 'x');
  await signInContact();
});

it('logs why the email failed even if the code cannot be dropped', async () => {
  email.mockRejectedValueOnce(new EmailNotSent('The server refused it'));
  database().exec("CREATE TRIGGER stop BEFORE DELETE ON sign_in_codes BEGIN SELECT RAISE(ABORT, 'disk problem'); END");
  try {
    await expect(submit('code', { phone: CONTACT })).rejects.toThrow('disk problem');
  } finally {
    database().exec('DROP TRIGGER stop');
  }
  expect(logs()).toEqual([expect.objectContaining({ message: 'The server refused it' })]);
});
