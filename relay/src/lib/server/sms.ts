import { twilio } from './settings.js';

const TIMEOUT_MS = 10_000;

/** Twilio answered that it will not send the SMS. After any other error the SMS may still arrive. */
export class SmsRefused extends Error {
  override name = 'SmsRefused';
}

/** The name of what cut the connection, such as ECONNREFUSED or TimeoutError. */
const reasonOf = (error: unknown): string => {
  const { name, cause }: { name?: string; cause?: { code?: string } } = Object(error);
  return String(cause?.code ?? name);
};

/** Sends one SMS through Twilio. Its error text can hold the phone number, so only its error code goes into the error. */
export async function sendSms(to: string, text: string): Promise<void> {
  const { accountSid, authToken, from } = twilio();
  const key = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: { authorization: `Basic ${key}` },
    body: new URLSearchParams({ To: to, From: from, Body: text }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }).catch((cause: unknown) => {
    throw new Error(`Twilio gave no answer: ${reasonOf(cause)}`, { cause });
  });
  if (response.ok) return;
  const code = await response.text().then(
    text => /"code": ?(\d+)/.exec(text)?.[1] ?? 'missing',
    (error: unknown) => `unread: ${reasonOf(error)}`
  );
  const why = `with status ${response.status}, error code ${code}`;
  throw response.status < 500 ? new SmsRefused(`Twilio refused the SMS ${why}`) : new Error(`Twilio failed ${why}`);
}
