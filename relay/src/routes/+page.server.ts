import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { giveCommand, phonesOf, type Command } from '#lib/server/commands.js';
import { database } from '#lib/server/database.js';
import { errorEntry, logError } from '#lib/server/log.js';
import { phoneNumber } from '#lib/server/people.js';
import { contextOf, logRefusal } from '#lib/server/refusals.js';
import { contactWith, dropCode, endSession, newCode, ownerWith, personWith, SESSION_SECONDS, startSession, type Person } from '#lib/server/signin.js';
import { sendSms } from '#lib/server/sms.js';

const COOKIE = 'rmc-session';

type Problem = 'number' | 'password' | 'tooManyTries' | 'tooManyCodes' | 'notSent' | 'code' | 'signedOut';
/** The form a problem is about, or null for the whole page. */
type Form = 'owner' | 'contact' | null;

/** The page's forms and what was typed in them. A password or code is never sent back. */
const refused = (event: RequestEvent, status: number, reason: string, shown: { form: Form; problem: Problem; phone: string; codeId?: string }) => {
  logRefusal(event, status, reason);
  return fail(status, { codeId: undefined, ...shown });
};

const typedText = (value: FormDataEntryValue | null) => (typeof value === 'string' ? value : '');

function signIn({ cookies }: RequestEvent, person: Person): never {
  cookies.set(COOKIE, startSession(database(), person, Date.now()), { path: '/', maxAge: SESSION_SECONDS, sameSite: 'lax' });
  redirect(303, '/');
}

/** An action that gives the phone named in the form a command. */
const give = (command: Command) => async (event: RequestEvent) => {
  const form = await event.request.formData();
  const db = database();
  const person = personWith(db, event.cookies.get(COOKIE), Date.now());
  if (person === null) return refused(event, 401, 'Not signed in', { form: null, problem: 'signedOut', phone: '' });
  giveCommand(db, person, typedText(form.get('phoneId')), command, Date.now());
  redirect(303, '/');
};

export const load = ({ cookies, setHeaders }: Pick<RequestEvent, 'cookies' | 'setHeaders'>) => {
  setHeaders({ 'cache-control': 'private, no-store' });
  const db = database();
  const person = personWith(db, cookies.get(COOKIE), Date.now());
  return { signedIn: person && { role: person.role, phones: phonesOf(db, person) } };
};

export const actions = {
  /** Signs the owner in with a password: an SMS would go to the stolen phone. */
  owner: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const typed = { form: 'owner', phone: typedText(form.get('phone')) } as const;
    const phone = phoneNumber(typed.phone);
    if (phone === null) return refused(event, 400, 'Phone number is not valid', { ...typed, problem: 'number' });
    const owner = await ownerWith(database(), phone, form.get('password'), Date.now());
    if (owner === 'too many') return refused(event, 429, 'Too many wrong passwords', { ...typed, problem: 'tooManyTries' });
    if (owner === 'wrong') return refused(event, 403, 'Number or password is wrong', { ...typed, problem: 'password' });
    return signIn(event, owner);
  },

  /** Sends a sign-in code to a trusted contact. */
  code: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const typed = { form: 'contact', phone: typedText(form.get('phone')) } as const;
    const phone = phoneNumber(typed.phone);
    if (phone === null) return refused(event, 400, 'Phone number is not valid', { ...typed, problem: 'number' });
    const db = database();
    const made = newCode(db, phone, Date.now());
    if (made === null) return refused(event, 429, 'Too many sign-in codes', { ...typed, problem: 'tooManyCodes' });
    try {
      // Without accents, which Brazilian carriers do not deliver reliably.
      if (made.isContact) await sendSms(phone, `Roubaram Meu Celular: seu codigo e ${made.code}. Vale por 10 minutos. Nao passe para ninguem.`);
    } catch (error) {
      dropCode(db, made.id);
      logError(errorEntry(error, contextOf(event, 'app', 502)));
      return fail(502, { ...typed, problem: 'notSent' as Problem, codeId: undefined });
    }
    return { ...typed, codeId: made.id, problem: undefined };
  },

  /** Signs a trusted contact in with the code from the SMS. */
  contact: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const codeId = typedText(form.get('codeId'));
    const contact = contactWith(database(), codeId, typedText(form.get('code')).replace(/\s/g, ''), Date.now());
    if (contact === null) return refused(event, 403, 'Sign-in code is wrong or has expired', { form: 'contact', problem: 'code', phone: typedText(form.get('phone')), codeId });
    return signIn(event, contact);
  },

  stolen: give('stolen'),
  stop: give('stop'),

  signOut: ({ cookies }: RequestEvent) => {
    const token = cookies.get(COOKIE);
    if (token !== undefined) endSession(database(), token);
    cookies.delete(COOKIE, { path: '/' });
    redirect(303, '/');
  }
};
