import type { APIRequestContext } from '@playwright/test';
import { requestText } from '../src/lib/server/signatures.js';
import { expect, test } from './fixtures.js';
import { pairedPhone } from './parear.js';

const LIMIT = 2 * 1024 * 1024;
const jpeg = (size: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 3, 7)]);
const mp4 = (size: number) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(size - 12, 7)]);

type Phone = Awaited<ReturnType<typeof pairedPhone>>;

function send(request: APIRequestContext, { phoneId, signText }: Phone, number: number, path: string, type: string, body: Buffer) {
  const signature = signText(requestText({ method: 'POST', path, phoneId, number: String(number), body }));
  return request.post(path, { data: body, headers: { 'content-type': type, 'x-rmc-phone': phoneId, 'x-rmc-number': String(number), 'x-rmc-signature': signature } });
}

test('a paired phone reports positions, events and files, and each gets the next place on the timeline', async ({ page, request }) => {
  const phone = await pairedPhone(page, request);
  const time = Date.now() - 86_400_000;
  const reports: [string, string, Buffer][] = [
    ['/api/v1/positions', 'application/json', Buffer.from(JSON.stringify({ time, latitude: -23.55, longitude: -46.63, accuracy: 15, battery: 62 }))],
    ['/api/v1/events', 'application/json', Buffer.from(JSON.stringify({ time, name: 'sim-removed' }))],
    [`/api/v1/media?kind=photo&time=${time}`, 'image/jpeg', jpeg(150_000)],
    [`/api/v1/media?kind=video&time=${time}`, 'video/mp4', mp4(LIMIT)],
    [`/api/v1/media?kind=audio&time=${time}`, 'audio/mp4', mp4(240_000)]
  ];
  let last = 0;
  for (const [index, [path, type, body]] of reports.entries()) {
    const answer = await send(request, phone, index + 1, path, type, body);
    expect(answer.status(), path).toBe(201);
    const { entryId, receivedAt } = await answer.json();
    expect(entryId).toBeGreaterThan(last);
    // The relay's own time, not the day-old one the phone sent.
    expect(Math.abs(receivedAt - Date.now())).toBeLessThan(60_000);
    last = entryId;
  }
  const [path, type, body] = reports[0];
  expect((await send(request, phone, 1, path, type, body)).status()).toBe(409);
});

test('a file over the limit is refused with an error id, and its number stays free', async ({ page, request }) => {
  const phone = await pairedPhone(page, request);
  const path = '/api/v1/media?kind=video&time=1';
  const refused = await send(request, phone, 1, path, 'video/mp4', mp4(LIMIT + 1));
  expect(refused.status()).toBe(413);
  // The id comes from the hook that logs the refusal.
  expect((await refused.json()).id).toMatch(/^[0-9a-f-]{36}$/);
  expect((await send(request, phone, 1, path, 'video/mp4', mp4(1000))).status()).toBe(201);
});
