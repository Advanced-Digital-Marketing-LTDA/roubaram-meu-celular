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

/** 1 to 100 characters, none of them a control character, line break or invisible one, because names go into SMS and email. */
const NAME = /^[^\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]{1,100}$/u;
const PHONE = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const MAX_EMAIL_LENGTH = 254;

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : null);

function phoneNumber(value: unknown): string | null {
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
  if (email === null || email.length > MAX_EMAIL_LENGTH || !EMAIL.test(email)) invalid.push('email');
  if (invalid.length > 0) return { invalid };
  return { person: { name, phone, whatsapp: whatsapp === phone ? null : whatsapp, email } as Person };
}

/** The signed request a change came in. */
export interface PhoneSource {
  phoneId: string;
  number: number;
}

/**
 * Replaces an owner's trusted contact and gives true, or gives false and keeps it when the same phone has already sent a
 * newer one. Changes from the relay page have no phone source and always apply.
 */
export function saveContact(db: DatabaseSync, ownerId: string, contact: Person, now: number, source: PhoneSource | null): boolean {
  const { phoneId, number } = source ?? { phoneId: null, number: null };
  const saved = db.prepare(
    `INSERT INTO contacts (owner_id, name, phone, whatsapp, email, updated_at, phone_id, request_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (owner_id) DO UPDATE SET
       name = excluded.name, phone = excluded.phone, whatsapp = excluded.whatsapp, email = excluded.email,
       updated_at = excluded.updated_at, phone_id = excluded.phone_id, request_number = excluded.request_number
     WHERE excluded.phone_id IS NULL OR contacts.phone_id IS NOT excluded.phone_id OR contacts.request_number < excluded.request_number`
  ).run(ownerId, contact.name, contact.phone, contact.whatsapp, contact.email, now, phoneId, number);
  return saved.changes === 1;
}

/** Stores an owner with their trusted contact, or updates the owner who has the same phone number. Gives the owner's id. */
export function saveOwner(db: DatabaseSync, owner: Person, contact: Person, now: number): string {
  const saved = db.prepare(
    `INSERT INTO owners (id, name, phone, whatsapp, email, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (phone) DO UPDATE SET name = excluded.name, whatsapp = excluded.whatsapp, email = excluded.email
     RETURNING id`
  ).get(crypto.randomUUID(), owner.name, owner.phone, owner.whatsapp, owner.email, now) as { id: string };
  saveContact(db, saved.id, contact, now, null);
  return saved.id;
}
