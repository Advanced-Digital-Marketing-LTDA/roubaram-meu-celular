import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { dropCode, IN_A_MINUTE, newCode, personWithCode, takeCode, type Purpose } from '#lib/server/codes.js';
import { giveCommand, stopperOf, type Command } from '#lib/server/commands.js';
import { database } from '#lib/server/database.js';
import { EmailNotSent, sendEmail } from '#lib/server/email.js';
import { errorEntry, logError } from '#lib/server/log.js';
import { visitOf } from '#lib/server/network.js';
import { phoneNumber } from '#lib/server/people.js';
import { contextOf, logRefusal, refuse } from '#lib/server/refusals.js';
import { endSession, SESSION_SECONDS, startSession, type Person } from '#lib/server/sessions.js';
import { ownerWith } from '#lib/server/signin.js';
import { smtp } from '#lib/server/settings.js';
import { COOKIE, shownTo, UNCACHED, visitor } from '#lib/server/visitor.js';

type Problem = 'number' | 'password' | 'stopPassword' | 'tooManyTries' | 'tooSoon' | 'tooManyCodes' | 'notSent' | 'unconfirmed' | 'code' | 'signedOut';
/** The form an answer is about, or null for the whole page. */
type Form = 'owner' | 'ownerCode' | 'contact' | 'stop' | null;
/** What a form about a code shows again: its number when signing in, its phone when stopping. */
type Typed = { form: Form; phone: string; phoneId?: string };

/** Every answer has the same fields, so the page can read each of them. */
const NOTHING_ELSE = { phoneId: undefined, codeId: undefined, askedAt: undefined, errorId: undefined };

/** The page's forms and what was typed in them. A password or code is never sent back. */
const refused = (event: RequestEvent, status: number, reason: string, shown: Typed & { problem: Problem; codeId?: string; askedAt?: number }) => {
  logRefusal(event, status, reason);
  return fail(status, { ...NOTHING_ELSE, ...shown });
};

const typedText = (value: FormDataEntryValue | null) => (typeof value === 'string' ? value : '');

function signIn({ cookies }: RequestEvent, person: Person): never {
  cookies.set(COOKIE, startSession(database(), person, Date.now()), { path: '/', maxAge: SESSION_SECONDS, sameSite: 'lax' });
  redirect(303, '/');
}

const EMAILS: Record<Purpose, (code: string) => { subject: string; text: string }> = {
  contact: code => signInEmail(code),
  owner: code => signInEmail(code),
  stop: code => ({ subject: 'Seu código para parar', text: `Roubaram Meu Celular: seu código para parar o modo roubado é ${code}. Vale por 10 minutos. Não passe para ninguém.` })
};
const signInEmail = (code: string) => ({ subject: 'Seu código para entrar', text: `Roubaram Meu Celular: seu código para entrar é ${code}. Vale por 10 minutos. Não passe para ninguém.` });

/** Sends a code to the emails of whoever has the number, and answers alike if nobody does. */
async function sendCode(event: RequestEvent, typed: Typed, { phone, purpose }: { phone: string; purpose: Purpose }) {
  // Without its settings no email can be sent. Failing for every number does not show who is an owner or a contact.
  smtp();
  const db = database();
  const visit = visitOf(event);
  const made = newCode(db, { phone, purpose }, visit);
  if ('tooMany' in made) return refused(event, 429, `Too many sign-in codes ${made.tooMany}`, { ...typed, problem: made.tooMany === IN_A_MINUTE ? 'tooSoon' : 'tooManyCodes' });
  const sent = { ...NOTHING_ELSE, ...typed, codeId: made.id, askedAt: visit.now };
  try {
    const refusals = made.to.length > 0 ? await sendEmail({ to: made.to, ...EMAILS[purpose](made.code) }) : [];
    for (const refusal of refusals) logError(errorEntry(refusal, contextOf(event, 'app', 502)));
  } catch (error) {
    const context = contextOf(event, 'app', 502);
    logError(errorEntry(error, context));
    if (!(error instanceof EmailNotSent)) return fail(502, { ...sent, problem: 'unconfirmed' as Problem, errorId: context.id });
    dropCode(db, made.id);
    return fail(502, { ...sent, problem: 'notSent' as Problem, codeId: undefined, errorId: context.id });
  }
  return { ...sent, problem: undefined };
}

const typedCode = (form: FormData) => ({ id: typedText(form.get('codeId')), code: typedText(form.get('code')).replace(/\s/g, '') });

const CODE_FORMS = { owner: 'ownerCode', contact: 'contact' } as const;

/** An action that sends a sign-in code. */
const askCode = (role: Person['role']) => async (event: RequestEvent) => {
  const form = await event.request.formData();
  const typed = { form: CODE_FORMS[role], phone: typedText(form.get('phone')) };
  const phone = phoneNumber(typed.phone);
  if (phone === null) return refused(event, 400, 'Phone number is not valid', { ...typed, problem: 'number' });
  return sendCode(event, typed, { phone, purpose: role });
};

/** An action that signs in with the code from the email. */
const enterCode = (role: Person['role']) => async (event: RequestEvent) => {
  const form = await event.request.formData();
  const { id, code } = typedCode(form);
  const person = personWithCode(database(), { id, code, role }, Date.now());
  if (person === null) return refused(event, 403, 'Sign-in code is wrong or has expired', { form: CODE_FORMS[role], problem: 'code', phone: typedText(form.get('phone')), codeId: id });
  return signIn(event, person);
};

const signedOut = (event: RequestEvent) => refused(event, 401, 'Not signed in', { form: null, problem: 'signedOut', phone: '' });

/** An action that gives the phone named in the form a command. */
const give = (command: Command) => async (event: RequestEvent) => {
  const form = await event.request.formData();
  const person = visitor(event.cookies);
  if (person === null) return signedOut(event);
  giveCommand(database(), person, { phoneId: typedText(form.get('phoneId')), command }, Date.now());
  redirect(303, '/');
};

export const load = ({ cookies, setHeaders }: Pick<RequestEvent, 'cookies' | 'setHeaders'>) => {
  setHeaders(UNCACHED);
  return shownTo(cookies);
};

export const actions = {
  /** Signs the owner in with a password, which needs no email at hand. */
  owner: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const typed = { form: 'owner', phone: typedText(form.get('phone')) } as const;
    const phone = phoneNumber(typed.phone);
    if (phone === null) return refused(event, 400, 'Phone number is not valid', { ...typed, problem: 'number' });
    const owner = await ownerWith(database(), { phone, password: form.get('password') }, visitOf(event));
    if (owner === 'wrong') return refused(event, 403, 'Number or password is wrong', { ...typed, problem: 'password' });
    if ('tooMany' in owner) return refused(event, 429, `Too many wrong passwords ${owner.tooMany}`, { ...typed, problem: 'tooManyTries' });
    return signIn(event, owner);
  },

  ownerCode: askCode('owner'),
  ownerEnter: enterCode('owner'),
  code: askCode('contact'),
  contact: enterCode('contact'),

  stolen: give('stolen'),
  /** The contact stops at once. An owner asks for a code first, and confirms with it. */
  stop: give('stop'),

  /** Sends a signed-in owner the code to stop. */
  askStop: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const person = visitor(event.cookies);
    if (person?.role !== 'owner') return signedOut(event);
    const { phone, canStop } = stopperOf(database(), person.ownerId);
    if (!canStop) return refuse(403, 'The owner has no email for a code');
    return sendCode(event, { form: 'stop', phone: '', phoneId: typedText(form.get('phoneId')) }, { phone, purpose: 'stop' });
  },

  /** Stops for a signed-in owner who gives both their password and the code. */
  ownerStop: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const person = visitor(event.cookies);
    if (person?.role !== 'owner') return signedOut(event);
    const { id, code } = typedCode(form);
    const phoneId = typedText(form.get('phoneId'));
    const typed = { form: 'stop', phone: '', phoneId, codeId: id, askedAt: Number(typedText(form.get('askedAt'))) } as const;
    const db = database();
    const { phone } = stopperOf(db, person.ownerId);
    const owner = await ownerWith(db, { phone, password: form.get('password') }, visitOf(event));
    if (owner === 'wrong') return refused(event, 403, 'Password is wrong', { ...typed, problem: 'stopPassword' });
    if ('tooMany' in owner) return refused(event, 429, `Too many wrong passwords ${owner.tooMany}`, { ...typed, problem: 'tooManyTries' });
    // The number is checked too, because the code may have been sent to another owner.
    if (takeCode(db, { id, code, purpose: 'stop' }, Date.now()) !== phone) return refused(event, 403, 'Code to stop is wrong or has expired', { ...typed, problem: 'code' });
    giveCommand(db, owner, { phoneId, command: 'stop', isConfirmed: true }, Date.now());
    redirect(303, '/');
  },

  signOut: ({ cookies }: RequestEvent) => {
    endSession(database(), String(cookies.get(COOKIE)));
    cookies.delete(COOKIE, { path: '/' });
    redirect(303, '/');
  }
};
