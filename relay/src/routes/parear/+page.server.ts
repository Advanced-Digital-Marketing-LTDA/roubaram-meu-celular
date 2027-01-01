import { fail, type RequestEvent } from '@sveltejs/kit';
import { database, inTransaction } from '#lib/server/database.js';
import { visitOf } from '#lib/server/network.js';
import { newPairingCode } from '#lib/server/pairing.js';
import { hashPassword, isPassword } from '#lib/server/passwords.js';
import { hasOtherEmailElsewhere, isSameEmail, parseOtherEmails, parsePerson, saveOtherEmails, saveOwner, type Person } from '#lib/server/people.js';
import { qrPath } from '#lib/server/qr.js';
import { logRefusal } from '#lib/server/refusals.js';
import { isSetupKey, origin, smtp } from '#lib/server/settings.js';
import { savePassword } from '#lib/server/signin.js';

const FIELDS = ['Name', 'Phone', 'Whatsapp', 'Email'] as const;
type PersonFormField = `${'owner' | 'contact'}${(typeof FIELDS)[number]}`;
type FormField = PersonFormField | 'ownerOtherEmails';
type WrongField = FormField | 'ownerPassword';

const typedText = (value: FormDataEntryValue | null) => (typeof value === 'string' ? value : '');

/** What was typed for one person, under the names the form uses. */
const typedPerson = (form: FormData, who: 'owner' | 'contact') =>
  Object.fromEntries(FIELDS.map(field => [`${who}${field}`, typedText(form.get(`${who}${field}`))])) as Record<PersonFormField, string>;

function readPerson(typed: Record<FormField, string>, who: 'owner' | 'contact') {
  const result = parsePerson({ name: typed[`${who}Name`], phone: typed[`${who}Phone`], whatsapp: typed[`${who}Whatsapp`], email: typed[`${who}Email`] });
  if ('person' in result) return result;
  return { invalid: result.invalid.map(field => `${who}${field[0].toUpperCase()}${field.slice(1)}` as FormField) };
}

/** Whether every field of the contact was left empty, because the owner has none. */
const hasNoContact = (typed: Record<FormField, string>) => FIELDS.every(field => typed[`contact${field}`].trim() === '');

/** The contact's fields that are the owner's too. A code for the contact must not reach whoever holds the stolen phone. */
function sharedFields(owner: Person, contact: Person | null): WrongField[] {
  if (contact === null) return [];
  const shared: WrongField[] = [];
  if (contact.phone === owner.phone) shared.push('contactPhone');
  if (isSameEmail(contact.email, owner.email)) shared.push('contactEmail');
  return shared;
}

/** Reads the owner's other emails, or gives null if they are wrong. Without a contact only the owner can stop, which takes a code at one of them. */
function readOtherEmails(typed: Record<FormField, string>): string[] | null {
  const emails = parseOtherEmails({ typed: typed.ownerOtherEmails, mainEmail: typed.ownerEmail });
  return hasNoContact(typed) && emails?.length === 0 ? null : emails;
}

type ReadForm = { owner: Person; contact: Person | null; otherEmails: string[]; password: string };

/** Reads the people, the owner's other emails and their password, or names every wrong field. */
function readForm(typed: Record<FormField, string>, password: unknown): ReadForm | { invalid: WrongField[] } {
  const owner = readPerson(typed, 'owner');
  const contact = hasNoContact(typed) ? { person: null } : readPerson(typed, 'contact');
  const otherEmails = readOtherEmails(typed);
  const invalid: WrongField[] = [owner, contact].flatMap(result => ('invalid' in result ? result.invalid : []));
  if (otherEmails === null) invalid.push('ownerOtherEmails');
  if (!isPassword(password)) return { invalid: [...invalid, 'ownerPassword'] };
  if (invalid.length > 0) return { invalid };
  const people = { owner: (owner as { person: Person }).person, contact: (contact as { person: Person | null }).person };
  const shared = sharedFields(people.owner, people.contact);
  return shared.length > 0 ? { invalid: shared } : { ...people, otherEmails: otherEmails as string[], password };
}

export const actions = {
  /** Stores the owner, their password, their other emails and the trusted contact if there is one, and shows the QR code that pairs one phone. */
  default: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const values = { ...typedPerson(form, 'owner'), ...typedPerson(form, 'contact'), ownerOtherEmails: typedText(form.get('ownerOtherEmails')) };
    if (!isSetupKey(form.get('setupKey'))) {
      logRefusal(event, 403, 'Setup key is wrong');
      return fail(403, { wrongKey: true, invalid: [] as WrongField[], values });
    }

    const wrong = (invalid: WrongField[]) => {
      logRefusal(event, 400, `Form is not valid: ${invalid.join(', ')}`);
      return fail(400, { wrongKey: false, invalid, values });
    };
    const read = readForm(values, form.get('ownerPassword'));
    if ('invalid' in read) return wrong(read.invalid);

    const address = origin();
    // A relay without its sign-in settings must fail here, not during a theft.
    const { now } = visitOf(event);
    smtp();
    const db = database();
    const hash = await hashPassword(read.password);
    if (read.contact !== null && hasOtherEmailElsewhere(db, read.contact, read.owner)) return wrong(['contactEmail']);
    const code = inTransaction(db, () => {
      const ownerId = saveOwner(db, read.owner, read.contact, now);
      saveOtherEmails(db, ownerId, read.otherEmails);
      savePassword(db, ownerId, hash);
      return newPairingCode(db, ownerId, now);
    });
    const link = `${address}/parear#${code}`;
    return { link, qr: qrPath(link) };
  }
};
