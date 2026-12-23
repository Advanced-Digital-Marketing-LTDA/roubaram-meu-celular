import { twilio } from './settings.js';

const TIMEOUT_MS = 10_000;

/** Sends one SMS through Twilio. Its error text can hold the phone number, so only its error code goes into the error. */
export async function sendSms(to: string, text: string): Promise<void> {
  const { accountSid, authToken, from } = twilio();
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}` },
    body: new URLSearchParams({ To: to, From: from, Body: text }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const answer = await response.text();
  if (response.ok) return;
  const code = /"code": ?(\d+)/.exec(answer)?.[1];
  throw new Error(`Twilio refused the SMS with status ${response.status} and ${code === undefined ? 'no error code' : `error code ${code}`}`);
}
