import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { sendSms, SmsRefused } from './sms';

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

/** An answer whose connection breaks before its text arrives. */
const cutOff = () => new ReadableStream({ start: controller => controller.error(new TypeError('terminated', { cause: { code: 'ECONNRESET' } })) });

it('asks Twilio to send the text to the number', async () => {
  send.mockResolvedValue(new Response('{"sid":"x"}', { status: 201 }));
  const wait = vi.spyOn(AbortSignal, 'timeout');
  onTestFinished(() => wait.mockRestore());
  await sendSms('+5511900000002', 'Oi & tchau');
  const [url, options] = send.mock.calls[0];
  expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/account/Messages.json');
  expect(options).toMatchObject({ method: 'POST', headers: { authorization: `Basic ${btoa('account:token')}` } });
  expect(Object.fromEntries(options?.body as URLSearchParams)).toEqual({ To: '+5511900000002', From: '+15550000000', Body: 'Oi & tchau' });
  expect(options?.signal).toBe(wait.mock.results[0].value);
  expect(wait).toHaveBeenCalledExactlyOnceWith(10_000);
});

it.each([
  [400, '{"code": 21211, "message": "+5511900000002 is not valid"}', 'Twilio refused the SMS with status 400, error code 21211'],
  [429, '{"code":20429}', 'Twilio refused the SMS with status 429, error code 20429'],
  [499, '<html>+5511900000002</html>', 'Twilio refused the SMS with status 499, error code missing'],
  [401, null, 'Twilio refused the SMS with status 401, error code unread: ECONNRESET']
])('knows a refusal by its status %i, and tells why without the phone number', async (status, answer, message) => {
  send.mockResolvedValue(new Response(answer ?? cutOff(), { status }));
  const error: unknown = await sendSms('+5511900000002', 'Oi').catch(thrown => thrown);
  expect(error).toBeInstanceOf(SmsRefused);
  expect(error).toMatchObject({ name: 'SmsRefused', message });
});

it('does not take a fault at Twilio for a refusal, because the SMS may still arrive', async () => {
  send.mockResolvedValue(new Response('{"code":20500}', { status: 500 }));
  const error: unknown = await sendSms('+5511900000002', 'Oi').catch(thrown => thrown);
  expect(error).toEqual(new Error('Twilio failed with status 500, error code 20500'));
  expect(error).not.toBeInstanceOf(SmsRefused);
});

it('counts a message as sent once Twilio takes it, even if the rest of the answer is lost', async () => {
  send.mockResolvedValue(new Response(cutOff(), { status: 201 }));
  await expect(sendSms('+5511900000002', 'Oi')).resolves.toBeUndefined();
});

it.each([
  [new TypeError('fetch failed', { cause: Object.assign(new Error('to 1.2.3.4'), { code: 'ECONNREFUSED' }) }), 'ECONNREFUSED'],
  [new DOMException('late', 'TimeoutError'), 'TimeoutError']
])('names why Twilio gave no answer to %s, which is no refusal', async (cause, reason) => {
  send.mockRejectedValue(cause);
  const error: unknown = await sendSms('+5511900000002', 'Oi').catch(thrown => thrown);
  expect(error).toEqual(new Error(`Twilio gave no answer: ${reason}`, { cause }));
  expect(error).not.toBeInstanceOf(SmsRefused);
});

it.each(['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER'])('sends nothing without %s', async name => {
  vi.stubEnv(name, '');
  await expect(sendSms('+5511900000002', 'Oi')).rejects.toThrow(`${name} must be set`);
  expect(send).not.toHaveBeenCalled();
});
