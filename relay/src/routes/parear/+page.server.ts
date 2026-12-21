import { fail, type RequestEvent } from '@sveltejs/kit';
import { database, inTransaction } from '#lib/server/database.js';
import { newPairingCode } from '#lib/server/pairing.js';
import { parsePerson, saveOwner } from '#lib/server/people.js';
import { qrPath } from '#lib/server/qr.js';
import { logRefusal } from '#lib/server/refusals.js';
import { isSetupKey, origin } from '#lib/server/settings.js';

const FIELDS = ['Name', 'Phone', 'Whatsapp', 'Email'] as const;
type FormField = `${'owner' | 'contact'}${(typeof FIELDS)[number]}`;

const typedText = (value: FormDataEntryValue | null) => (typeof value === 'string' ? value : '');

/** What was typed for one person, under the names the form uses. */
const typedPerson = (form: FormData, who: 'owner' | 'contact') =>
  Object.fromEntries(FIELDS.map(field => [`${who}${field}`, typedText(form.get(`${who}${field}`))])) as Record<FormField, string>;

function readPerson(typed: Record<FormField, string>, who: 'owner' | 'contact') {
  const result = parsePerson({ name: typed[`${who}Name`], phone: typed[`${who}Phone`], whatsapp: typed[`${who}Whatsapp`], email: typed[`${who}Email`] });
  if ('person' in result) return result;
  return { invalid: result.invalid.map(field => `${who}${field[0].toUpperCase()}${field.slice(1)}` as FormField) };
}

export const actions = {
  /** Stores the owner and trusted contact, and shows the QR code that pairs one phone. */
  default: async (event: RequestEvent) => {
    const form = await event.request.formData();
    const values = { ...typedPerson(form, 'owner'), ...typedPerson(form, 'contact') };
    if (!isSetupKey(form.get('setupKey'))) {
      logRefusal(event, 403, 'Setup key is wrong');
      return fail(403, { wrongKey: true, invalid: [] as FormField[], values });
    }

    const owner = readPerson(values, 'owner');
    const contact = readPerson(values, 'contact');
    if ('invalid' in owner || 'invalid' in contact) {
      const invalid = [owner, contact].flatMap(result => ('invalid' in result ? result.invalid : []));
      logRefusal(event, 400, `Form is not valid: ${invalid.join(', ')}`);
      return fail(400, { wrongKey: false, invalid, values });
    }

    const address = origin();
    const db = database();
    const now = Date.now();
    const code = inTransaction(db, () => newPairingCode(db, saveOwner(db, owner.person, contact.person, now), now));
    const link = `${address}/parear#${code}`;
    return { link, qr: qrPath(link) };
  }
};
