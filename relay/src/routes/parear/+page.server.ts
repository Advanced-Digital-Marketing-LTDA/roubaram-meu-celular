import { fail, type RequestEvent } from '@sveltejs/kit';
import { database, inTransaction } from '#lib/server/database.js';
import { visitOf } from '#lib/server/network.js';
import { newPairingCode } from '#lib/server/pairing.js';
import { hashPassword, isPassword } from '#lib/server/passwords.js';
import { parsePerson, saveOwner, type Person } from '#lib/server/people.js';
import { qrPath } from '#lib/server/qr.js';
import { logRefusal } from '#lib/server/refusals.js';
import { isSetupKey, origin, twilio } from '#lib/server/settings.js';
import { savePassword } from '#lib/server/signin.js';

const FIELDS = ['Name', 'Phone', 'Whatsapp', 'Email'] as const;
type FormField = `${'owner' | 'contact'}${(typeof FIELDS)[number]}`;
type WrongField = FormField | 'ownerPassword';

const typedText = (value: FormDataEntryValue | null) => (typeof value === 'string' ? value : '');

/** What was typed for one person, under the names the form uses. */
const typedPerson = (form: FormData, who: 'owner' | 'contact') =>
  Object.fromEntries(FIELDS.map(field => [`${who}${field}`, typedText(form.get(`${who}${field}`))])) as Record<FormField, string>;

function readPerson(typed: Record<FormField, string>, who: 'owner' | 'contact') {
  const result = parsePerson({ name: typed[`${who}Name`], phone: typed[`${who}Phone`], whatsapp: typed[`${who}Whatsapp`], email: typed[`${who}Email`] });
  if ('person' in result) return result;
  return { invalid: result.invalid.map(field => `${who}${field[0].toUpperCase()}${field.slice(1)}` as FormField) };
}

/** Reads both people and the owner's password, or names every wrong field. */
function readForm(typed: Record<FormField, string>, password: unknown): { owner: Person; contact: Person; password: string } | { invalid: WrongField[] } {
  const people = [readPerson(typed, 'owner'), readPerson(typed, 'contact')];
  const invalid: WrongField[] = people.flatMap(result => ('invalid' in result ? result.invalid : []));
  if (!isPassword(password)) return { invalid: [...invalid, 'ownerPassword'] };
  if (invalid.length > 0) return { invalid };
  const [owner, contact] = people.map(result => (result as { person: Person }).person);
  // Sign-in codes sent to the owner's own number would reach whoever holds the stolen phone.
  return owner.phone === contact.phone ? { invalid: ['contactPhone'] } : { owner, contact, password };
}

export const actions = {
  /** Stores the owner, their password and the trusted contact, and shows the QR code that pairs one phone. */
  default: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const values = { ...typedPerson(form, 'owner'), ...typedPerson(form, 'contact') };
    if (!isSetupKey(form.get('setupKey'))) {
      logRefusal(event, 403, 'Setup key is wrong');
      return fail(403, { wrongKey: true, invalid: [] as WrongField[], values });
    }

    const read = readForm(values, form.get('ownerPassword'));
    if ('invalid' in read) {
      logRefusal(event, 400, `Form is not valid: ${read.invalid.join(', ')}`);
      return fail(400, { wrongKey: false, invalid: read.invalid, values });
    }

    const address = origin();
    // A relay without its sign-in settings must fail here, not during a theft.
    const { now } = visitOf(event);
    twilio();
    const db = database();
    const hash = await hashPassword(read.password);
    const code = inTransaction(db, () => {
      const ownerId = saveOwner(db, read.owner, read.contact, now);
      savePassword(db, ownerId, hash);
      return newPairingCode(db, ownerId, now);
    });
    const link = `${address}/parear#${code}`;
    return { link, qr: qrPath(link) };
  }
};
