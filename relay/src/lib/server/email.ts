import { createTransport } from 'nodemailer';
import { smtp } from './settings.js';

const TIMEOUT_MS = 10_000;
const SENDER_NAME = 'Roubaram Meu Celular';

export interface Email {
  to: string[];
  subject: string;
  text: string;
}

/** The email did not go out: no mail server took it. After any other error it may still arrive. */
export class EmailNotSent extends Error {
  override name = 'EmailNotSent';
}

/** What nodemailer adds to an error. Its message can hold an email address, so it never goes into the log. */
type MailError = { code?: string; originalCode?: string; responseCode?: number; command?: string; rejectedErrors?: MailError[] };

const MIN_REFUSAL = 400;
/** What goes wrong before the relay could hand over an email: no such server, nothing listening, no encryption or no sign-in. */
const BEFORE_SENDING = ['EDNS', 'ECONNREFUSED', 'ETLS', 'EAUTH'];
/** What Node's codes for a certificate it does not trust have in common, such as CERT_HAS_EXPIRED. */
const BAD_CERTIFICATE = /CERT|SIGNATURE/;

/** The same error in words that hold no address. */
function withoutAddress(error: unknown): Error {
  const { code, originalCode, responseCode, command, rejectedErrors }: MailError = Object(error);
  if (Number(responseCode) >= MIN_REFUSAL) {
    const statuses = (rejectedErrors ?? [{ responseCode }]).map(refusal => refusal.responseCode);
    return new EmailNotSent(`The mail server refused the email at ${command} with status ${statuses.join(', ')}`, { cause: error });
  }
  const reason = [code, originalCode].filter(Boolean).join(' ');
  const isBeforeSending = BEFORE_SENDING.some(known => known === code || known === originalCode) || BAD_CERTIFICATE.test(reason);
  if (isBeforeSending) return new EmailNotSent(`The email was not sent: ${reason}`, { cause: error });
  return new Error(`The mail server did not confirm the email: ${reason}`, { cause: error });
}

/**
 * Sends one email over the SMTP server in the settings, always encrypted and signed in. Gives the refusals of single
 * recipients when the server took the email for others, and throws when it took it for none.
 */
export async function sendEmail({ to, subject, text }: Email): Promise<Error[]> {
  const { host, port, tls, user, password, from } = smtp();
  const transport = createTransport({ host, port, secure: tls === 'implicit', requireTLS: true, forceAuth: true, auth: { user, pass: password } });
  try {
    const { rejectedErrors = [] }: MailError = await transport.sendMail({
      from: { name: SENDER_NAME, address: from },
      to: to.map(address => ({ name: '', address })),
      subject,
      text,
      textEncoding: 'quoted-printable',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    return rejectedErrors.map(withoutAddress);
  } catch (error) {
    throw withoutAddress(error);
  }
}
