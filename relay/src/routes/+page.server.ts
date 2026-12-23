import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { contactWith, dropCode, IN_A_MINUTE, newCode } from '#lib/server/codes.js';
import { giveCommand, type Command } from '#lib/server/commands.js';
import { database } from '#lib/server/database.js';
import { errorEntry, logError } from '#lib/server/log.js';
import { visitOf } from '#lib/server/network.js';
import { phoneNumber } from '#lib/server/people.js';
import { contextOf, logRefusal } from '#lib/server/refusals.js';
import { endSession, SESSION_SECONDS, startSession, type Person } from '#lib/server/sessions.js';
import { ownerWith } from '#lib/server/signin.js';
import { twilio } from '#lib/server/settings.js';
import { sendSms, SmsRefused } from '#lib/server/sms.js';
import { COOKIE, shownTo, UNCACHED, visitor } from '#lib/server/visitor.js';

type Problem = 'number' | 'password' | 'tooManyTries' | 'tooSoon' | 'tooManyCodes' | 'notSent' | 'unconfirmed' | 'code' | 'signedOut';
/** The form a problem is about, or null for the whole page. */
type Form = 'owner' | 'contact' | null;

/** The page's forms and what was typed in them. A password or code is never sent back. */
const refused = (event: RequestEvent, status: number, reason: string, shown: { form: Form; problem: Problem; phone: string; codeId?: string }) => {
  logRefusal(event, status, reason);
  return fail(status, { codeId: undefined, errorId: undefined, ...shown });
};

const typedText = (value: FormDataEntryValue | null) => (typeof value === 'string' ? value : '');

function signIn({ cookies }: RequestEvent, person: Person): never {
  cookies.set(COOKIE, startSession(database(), person, Date.now()), { path: '/', maxAge: SESSION_SECONDS, sameSite: 'lax' });
  redirect(303, '/');
}

/** An action that gives the phone named in the form a command. */
const give = (command: Command) => async (event: RequestEvent) => {
  const form = await event.request.formData();
  const person = visitor(event.cookies);
  if (person === null) return refused(event, 401, 'Not signed in', { form: null, problem: 'signedOut', phone: '' });
  giveCommand(database(), person, { phoneId: typedText(form.get('phoneId')), command }, Date.now());
  redirect(303, '/');
};

export const load = ({ cookies, setHeaders }: Pick<RequestEvent, 'cookies' | 'setHeaders'>) => {
  setHeaders(UNCACHED);
  return shownTo(cookies);
};

export const actions = {
  /** Signs the owner in with a password: an SMS would go to the stolen phone. */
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

  /** Sends a sign-in code to a trusted contact. */
  code: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const typed = { form: 'contact', phone: typedText(form.get('phone')) } as const;
    const phone = phoneNumber(typed.phone);
    if (phone === null) return refused(event, 400, 'Phone number is not valid', { ...typed, problem: 'number' });
    // Without its settings no SMS can be sent. Failing for every number does not show who is a contact.
    twilio();
    const db = database();
    const made = newCode(db, phone, visitOf(event));
    if ('tooMany' in made) return refused(event, 429, `Too many sign-in codes ${made.tooMany}`, { ...typed, problem: made.tooMany === IN_A_MINUTE ? 'tooSoon' : 'tooManyCodes' });
    try {
      // Without accents, which Brazilian carriers do not deliver reliably.
      if (made.code !== null) await sendSms(phone, `Roubaram Meu Celular: seu codigo e ${made.code}. Vale por 10 minutos. Nao passe para ninguem.`);
    } catch (error) {
      const context = contextOf(event, 'app', 502);
      logError(errorEntry(error, context));
      if (!(error instanceof SmsRefused)) return fail(502, { ...typed, problem: 'unconfirmed' as Problem, codeId: made.id, errorId: context.id });
      dropCode(db, made.id);
      return fail(502, { ...typed, problem: 'notSent' as Problem, codeId: undefined, errorId: context.id });
    }
    return { ...typed, codeId: made.id, problem: undefined, errorId: undefined };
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
    endSession(database(), String(cookies.get(COOKIE)));
    cookies.delete(COOKIE, { path: '/' });
    redirect(303, '/');
  }
};
