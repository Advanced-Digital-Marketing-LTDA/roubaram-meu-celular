import { createHash, timingSafeEqual } from 'node:crypto';
import { isEmail } from './people.js';

const MIN_SETUP_KEY_LENGTH = 32;
const digest = (text: string) => createHash('sha256').update(text).digest();

/** Compares what was typed with SETUP_KEY in constant time. Fails if the relay has no SETUP_KEY long enough to resist guessing. */
export function isSetupKey(given: unknown): boolean {
  const key = process.env.SETUP_KEY;
  if (key === undefined || key.length < MIN_SETUP_KEY_LENGTH) throw new Error(`SETUP_KEY must have at least ${MIN_SETUP_KEY_LENGTH} characters`);
  return typeof given === 'string' && timingSafeEqual(digest(given), digest(key));
}

/** The folder that holds the relay's database. */
export function dataDir(): string {
  const dir = process.env.DATA_DIR;
  if (!dir) throw new Error('DATA_DIR must name the folder for the database');
  return dir;
}

/** The relay's public address, which goes into QR codes. The request's own Host header is never trusted for this. */
export function origin(): string {
  const address = URL.parse(String(process.env.ORIGIN));
  if (address === null || !['http:', 'https:'].includes(address.protocol)) throw new Error('ORIGIN must be the public http or https address of the relay');
  return address.origin;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
}

/** The header that gives a visitor's address. Without it every visitor behind the proxy would share the limits on guessing. */
export const addressHeader = () => required('ADDRESS_HEADER');

const TLS_MODES = ['implicit', 'starttls'] as const;

function smtpPort(): number {
  const port = Number(required('SMTP_PORT'));
  const isInRange = port >= 1 && port <= 65_535;
  if (!isInRange || !Number.isInteger(port)) throw new Error('SMTP_PORT must be a port number');
  return port;
}

function smtpTls() {
  const mode = required('SMTP_TLS');
  const tls = TLS_MODES.find(known => known === mode);
  if (tls === undefined) throw new Error(`SMTP_TLS must be ${TLS_MODES.join(' or ')}`);
  return tls;
}

/** The mail server that sends the relay's email. There is no mode without encryption, because the codes sign people in. */
export function smtp() {
  const from = required('SMTP_FROM');
  if (!isEmail(from)) throw new Error('SMTP_FROM must be an email address');
  return { host: required('SMTP_HOST'), port: smtpPort(), tls: smtpTls(), user: required('SMTP_USER'), password: required('SMTP_PASSWORD'), from };
}
