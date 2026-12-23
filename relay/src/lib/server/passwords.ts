import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const COST: ScryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const LENGTH = 32;

/** The same letters can arrive in two forms of different lengths, depending on the keyboard. */
const sameForm = (password: string) => password.normalize('NFC');

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(sameForm(password), salt, LENGTH, COST, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** A password an owner may choose: 8 to 100 characters. */
export function isPassword(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const { length } = sameForm(value);
  return length >= 8 && length <= 100;
}

/** The salt and hash to store for a password, as `salt:hash`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}:${(await derive(password, salt)).toString('base64')}`;
}

/** Compares a password with a stored hash. With no hash to compare it takes as long, so the time does not show who is an owner. */
export async function matchesPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [salt, hash] = String(stored).split(':').map(part => Buffer.from(part, 'base64'));
  const key = await derive(password, salt);
  return stored !== undefined && timingSafeEqual(key, hash);
}
