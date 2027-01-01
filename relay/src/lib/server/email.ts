import { createTransport } from 'nodemailer';
import { smtp } from './settings.js';

const TIMEOUT_MS = 10_000;
const SENDER_NAME = 'Roubaram Meu Celular';

export interface Email {
  to: string[];
  subject: string;
  text: string;
}

/** The mail server answered that it will not take the email. After any other error the email may still arrive. */
export class EmailRefused extends Error {
  override name = 'EmailRefused';
}

/** What nodemailer adds to an error. Its message can hold an email address, so it never goes into the log. */
type MailError = { code?: string; originalCode?: string; responseCode?: number; command?: string; rejectedErrors?: unknown[] };

const MIN_REFUSAL = 400;

/** The same error in words that hold no address. */
function withoutAddress(error: unknown): Error {
  const { code, originalCode, responseCode, command }: MailError = Object(error);
  if (Number(responseCode) >= MIN_REFUSAL) return new EmailRefused(`The mail server refused the email at ${command} with status ${responseCode}`, { cause: error });
  return new Error(`The mail server did not confirm the email: ${originalCode ?? code}`, { cause: error });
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
