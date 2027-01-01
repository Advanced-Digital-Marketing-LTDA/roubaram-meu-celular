import type { DatabaseSync } from 'node:sqlite';

export interface Person {
  name: string;
  /** E.164, such as +5511987654321. */
  phone: string;
  /** Set only when it is not the phone number. */
  whatsapp: string | null;
  email: string;
}

export type PersonField = keyof Person;

/** 1 to 100 characters, none of them a control character, line break or invisible one, because names go into email. */
const NAME = /^[^\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]{1,100}$/u;
const PHONE = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_OTHER_EMAILS = 5;

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : null);

export const isEmail = (text: string) => text.length <= MAX_EMAIL_LENGTH && EMAIL.test(text);

/** An address as its mailbox: without capital letters, and without the tag some servers take after a plus sign. */
const mailbox = (email: string) => email.toLowerCase().replace(/\+[^@]*/, '');

/** Whether two addresses reach the same mailbox. */
export const isSameEmail = (one: string, other: string) => mailbox(one) === mailbox(other);

/** A phone number as typed, in E.164 form, or null if it is not one. */
export function phoneNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const number = value.replace(/[\s().-]/g, '');
  return PHONE.test(number) ? number : null;
}

/** Cleans up what was typed for an owner or trusted contact, or names the fields that are wrong. */
export function parsePerson(input: unknown): { person: Person } | { invalid: PersonField[] } {
  const fields: Partial<Record<PersonField, unknown>> = Object(input);
  const name = trimmed(fields.name);
  const phone = phoneNumber(fields.phone);
  const noWhatsapp = fields.whatsapp === undefined || fields.whatsapp === null || trimmed(fields.whatsapp) === '';
  const whatsapp = noWhatsapp ? null : phoneNumber(fields.whatsapp);
  const email = trimmed(fields.email);

  const invalid: PersonField[] = [];
  if (name === null || !NAME.test(name)) invalid.push('name');
  if (phone === null) invalid.push('phone');
  if (!noWhatsapp && whatsapp === null) invalid.push('whatsapp');
  if (email === null || !isEmail(email)) invalid.push('email');
  if (invalid.length > 0) return { invalid };
  return { person: { name, phone, whatsapp: whatsapp === phone ? null : whatsapp, email } as Person };
}

/**
 * Reads the owner's emails that are not open on the phone, typed with commas between them, or gives null if one is wrong.
 * The owner's main email is wrong here: the stolen phone shows what arrives there.
 */
export function parseOtherEmails({ typed, mainEmail }: { typed: string; mainEmail: string }): string[] | null {
  const emails = typed.split(',').map(email => email.trim()).filter(Boolean);
  const different = emails.filter((email, index) => emails.findIndex(other => isSameEmail(other, email)) === index);
  if (different.length > MAX_OTHER_EMAILS || different.some(email => !isEmail(email) || isSameEmail(email, mainEmail.trim()))) return null;
  return different;
}

/**
 * Whether another owner has the same contact under another email. A contact's code opens the phones of every owner who chose
 * them, so a wrong email on one owner's form must not get a code that opens another's.
 */
export function hasOtherEmailElsewhere(db: DatabaseSync, contact: Person, owner: Person): boolean {
  const elsewhere = db.prepare('SELECT contacts.email FROM contacts JOIN owners ON owners.id = owner_id WHERE contacts.phone = ? AND owners.phone <> ?').all(contact.phone, owner.phone);
  return elsewhere.some(({ email }) => String(email).toLowerCase() !== contact.email.toLowerCase());
}

/** Stores an owner with their trusted contact, if there is one, or updates the owner who has the same phone number. Gives the owner's id. */
export function saveOwner(db: DatabaseSync, owner: Person, contact: Person | null, now: number): string {
  const saved = db.prepare(
    `INSERT INTO owners (id, name, phone, whatsapp, email, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (phone) DO UPDATE SET name = excluded.name, whatsapp = excluded.whatsapp, email = excluded.email
     RETURNING id`
  ).get(crypto.randomUUID(), owner.name, owner.phone, owner.whatsapp, owner.email, now) as { id: string };
  // Codes and sessions from before the change may belong to an email that is no longer theirs.
  db.prepare('DELETE FROM sessions WHERE contact_phone = ?').run(contact?.phone ?? null);
  db.prepare('UPDATE sign_in_codes SET tries_left = 0 WHERE phone IN (?, ?)').run(owner.phone, contact?.phone ?? owner.phone);
  if (contact === null) {
    db.prepare('DELETE FROM contacts WHERE owner_id = ?').run(saved.id);
    return saved.id;
  }
  db.prepare(
    `INSERT INTO contacts (owner_id, name, phone, whatsapp, email, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (owner_id) DO UPDATE SET
       name = excluded.name, phone = excluded.phone, whatsapp = excluded.whatsapp, email = excluded.email, updated_at = excluded.updated_at`
  ).run(saved.id, contact.name, contact.phone, contact.whatsapp, contact.email, now);
  return saved.id;
}

/** Replaces the emails an owner's codes go to. */
export function saveOtherEmails(db: DatabaseSync, ownerId: string, emails: string[]): void {
  db.prepare('DELETE FROM owner_other_emails WHERE owner_id = ?').run(ownerId);
  const add = db.prepare('INSERT INTO owner_other_emails (owner_id, email) VALUES (?, ?)');
  for (const email of emails) add.run(ownerId, email);
}
