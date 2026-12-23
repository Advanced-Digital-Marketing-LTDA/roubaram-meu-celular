import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sendSms } from './sms';

const send = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal('fetch', send);
  vi.stubEnv('TWILIO_ACCOUNT_SID', 'account');
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'token');
  vi.stubEnv('TWILIO_FROM_NUMBER', '+15550000000');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  send.mockReset();
});

it('asks Twilio to send the text to the number', async () => {
  send.mockResolvedValue(new Response('{"sid":"x"}', { status: 201 }));
  await sendSms('+5511900000002', 'Oi & tchau');
  const [url, options] = send.mock.calls[0];
  expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/account/Messages.json');
  expect(options).toMatchObject({ method: 'POST', headers: { authorization: `Basic ${btoa('account:token')}` } });
  expect(Object.fromEntries(options?.body as URLSearchParams)).toEqual({ To: '+5511900000002', From: '+15550000000', Body: 'Oi & tchau' });
  expect(options?.signal).toBeInstanceOf(AbortSignal);
});

it.each([
  ['{"code": 21211, "message": "+5511900000002 is not valid"}', 'Twilio refused the SMS with status 400 and error code 21211'],
  ['{"code":21614}', 'Twilio refused the SMS with status 400 and error code 21614'],
  ['<html>+5511900000002</html>', 'Twilio refused the SMS with status 400 and no error code']
])('fails without the phone number when Twilio answers %s', async (answer, message) => {
  send.mockResolvedValue(new Response(answer, { status: 400 }));
  await expect(sendSms('+5511900000002', 'Oi')).rejects.toThrow(new Error(message));
});

it.each(['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER'])('sends nothing without %s', async name => {
  vi.stubEnv(name, '');
  await expect(sendSms('+5511900000002', 'Oi')).rejects.toThrow(`${name} must be set`);
  expect(send).not.toHaveBeenCalled();
});
