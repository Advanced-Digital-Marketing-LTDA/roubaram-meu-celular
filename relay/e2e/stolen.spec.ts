import type { APIRequestContext, Page } from '@playwright/test';
import { requestText } from '../src/lib/server/signatures.js';
import { expect, fromNewAddress, test } from './fixtures.js';
import { newNumber, ownerPassword, pairedPhone } from './parear.js';

const FAKE_TWILIO = 'http://127.0.0.1:4331';

type Phone = Awaited<ReturnType<typeof pairedPhone>>;

function askForCommand(request: APIRequestContext, { phoneId, signText }: Phone, number: number, after: number) {
  const path = `/api/v1/command?after=${after}`;
  const signature = signText(requestText({ method: 'GET', path, phoneId, number: String(number), body: Buffer.alloc(0) }));
  return request.get(path, { headers: { 'x-rmc-phone': phoneId, 'x-rmc-number': String(number), 'x-rmc-signature': signature } });
}

const button = (page: Page, action: string) => page.locator(`form[action="?/${action}"] button`);
const status = (page: Page) => page.locator('[data-command]');

async function askForCode(page: Page, phone: string) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('#contactPhone').fill(phone);
  await button(page, 'code').click();
  await expect(page.locator('#code')).toBeVisible();
}

async function signInOwner(page: Page, phone: string, password: string) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('#ownerPhone').fill(phone);
  await page.locator('#password').fill(password);
  await button(page, 'owner').click();
}

test('the contact signs in by SMS and starts and stops stolen mode on a waiting phone', async ({ page, request }) => {
  const phone = await pairedPhone(page, request);
  await askForCode(page, phone.contactPhone);
  const message = await (await request.get(FAKE_TWILIO, { params: { to: phone.contactPhone } })).text();
  await page.locator('#code').fill(String(/\d{6}/.exec(message)));
  await button(page, 'contact').click();
  await expect(page.locator(`[data-phone="${phone.phoneId}"]`)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  let last = 0;
  for (const [index, command] of ['stolen', 'stop'].entries()) {
    const waiting = askForCommand(request, phone, index + 1, last);
    await button(page, command).click();
    const answer = await waiting;
    expect(answer.status()).toBe(200);
    const given = await answer.json();
    expect(given).toMatchObject({ command });
    await expect(status(page)).toHaveAttribute('data-command', command);
    await expect(status(page)).toHaveAttribute('data-received', 'false');
    last = given.commandId;
  }

  // The phone's next request says it has the command. It is held, and the page shows the news by itself.
  const held = askForCommand(request, phone, 3, last);
  await expect(status(page)).toHaveAttribute('data-received', 'true', { timeout: 10_000 });
  await button(page, 'stolen').click();
  expect(await (await held).json()).toMatchObject({ command: 'stolen' });

  await button(page, 'signOut').click();
  await expect(page.locator('#ownerPhone')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-phone]')).toHaveCount(0);
});

test('the owner signs in by password from any phone, and can only say it was stolen', async ({ page, request }) => {
  const phone = await pairedPhone(page, request);
  await signInOwner(page, phone.ownerPhone, ownerPassword);
  await expect(button(page, 'stolen')).toBeVisible();
  await expect(button(page, 'stop')).toHaveCount(0);
  await button(page, 'stolen').click();
  await expect(status(page)).toHaveAttribute('data-command', 'stolen');
  expect(await (await askForCommand(request, phone, 1, 0)).json()).toMatchObject({ command: 'stolen' });
});

test('a stranger who uses up their tries does not lock the owner out', async ({ page, request, playwright, baseURL }) => {
  const phone = await pairedPhone(page, request);
  const stranger = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { ...fromNewAddress(), origin: String(baseURL) } });
  const guess = () => stranger.post('/?/owner', { form: { phone: phone.ownerPhone, password: 'outra senha' }, headers: { accept: 'text/html' } });
  for (let tries = 0; tries < 10; tries += 1) expect((await guess()).status()).toBe(403);
  expect((await guess()).status()).toBe(429);
  await stranger.dispose();
  await signInOwner(page, phone.ownerPhone, ownerPassword);
  await expect(button(page, 'stolen')).toBeVisible();
});

test('signing out hides the phones at once, and a late answer does not bring them back', async ({ page, request }) => {
  const phone = await pairedPhone(page, request);
  await signInOwner(page, phone.ownerPhone, ownerPassword);
  await button(page, 'stolen').click();
  await expect(status(page)).toHaveAttribute('data-command', 'stolen');
  const { promise: held, resolve: hold } = Promise.withResolvers<() => Promise<void>>();
  await page.route('**/phones.json', async route => {
    const response = await route.fetch();
    hold(() => route.fulfill({ response }));
  });
  const letAnswerIn = await held;
  await button(page, 'signOut').click();
  await expect(page.locator('#ownerPhone')).toBeVisible();
  await letAnswerIn();
  await page.waitForTimeout(500);
  await expect(page.locator('[data-phone]')).toHaveCount(0);

  await page.unroute('**/phones.json');
  await signInOwner(page, phone.ownerPhone, ownerPassword);
  await expect(status(page)).toHaveAttribute('data-command', 'stolen');
});

test('a number that is no contact gets no SMS', async ({ page, request }) => {
  const number = newNumber();
  await askForCode(page, number);
  expect((await request.get(FAKE_TWILIO, { params: { to: number } })).status()).toBe(404);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the owner can still say it was stolen', async ({ page, request }) => {
    const phone = await pairedPhone(page, request);
    await signInOwner(page, phone.ownerPhone, ownerPassword);
    await button(page, 'stolen').click();
    await expect(status(page)).toHaveAttribute('data-command', 'stolen');
  });
});

test.describe('wrong password', () => {
  test.use({ allowedResponses: [{ path: '/', status: 403 }] });

  test('a wrong password keeps the number and shows no phone', async ({ page, request }) => {
    const phone = await pairedPhone(page, request);
    await signInOwner(page, phone.ownerPhone, 'outra senha');
    await expect(page.locator('#owner-problem')).toBeVisible();
    await expect(page.locator('#ownerPhone')).toHaveValue(phone.ownerPhone);
    await expect(page.locator('[data-phone]')).toHaveCount(0);
  });
});

test.describe('ended session', () => {
  test.use({ allowedResponses: [{ path: '/', status: 401 }] });

  test('a button pressed after the session ended says so and asks to sign in again', async ({ page, request }) => {
    const phone = await pairedPhone(page, request);
    await signInOwner(page, phone.ownerPhone, ownerPassword);
    await expect(button(page, 'stolen')).toBeVisible();
    await page.context().clearCookies();
    await button(page, 'stolen').click();
    await expect(page.locator('#signed-out')).toBeVisible();
    await expect(page.locator('[data-phone]')).toHaveCount(0);

    await page.locator('#ownerPhone').fill(phone.ownerPhone);
    await page.locator('#password').fill(ownerPassword);
    await button(page, 'owner').click();
    await expect(button(page, 'stolen')).toBeVisible();
  });
});

test.describe('lost network', () => {
  test.use({ lostRequests: ['/?/stolen', '/phones.json'], expectedLog: /^(TypeError: Failed to fetch|The relay did not confirm)/ });

  test('a press without an answer says so and keeps the buttons, and a lost refresh does not stop the page', async ({ page, request }) => {
    const phone = await pairedPhone(page, request);
    await signInOwner(page, phone.ownerPhone, ownerPassword);
    await expect(button(page, 'stolen')).toBeVisible();

    await page.route('**/?/stolen', route => route.abort());
    await button(page, 'stolen').click();
    await expect(page.locator('#no-answer')).toBeVisible();
    await expect(status(page)).toHaveCount(0);
    await page.unroute('**/?/stolen');
    await button(page, 'stolen').click();
    await expect(status(page)).toHaveAttribute('data-received', 'false');
    await expect(page.locator('#no-answer')).toHaveCount(0);

    await page.context().setOffline(true);
    await expect(page.locator('#offline')).toBeVisible({ timeout: 10_000 });
    await expect(button(page, 'stolen')).toBeVisible();
    await page.context().setOffline(false);
    const { commandId } = await (await askForCommand(request, phone, 1, 0)).json();
    const held = askForCommand(request, phone, 2, commandId);
    await expect(status(page)).toHaveAttribute('data-received', 'true', { timeout: 10_000 });
    await expect(page.locator('#offline')).toHaveCount(0);
    await button(page, 'stolen').click();
    expect((await held).status()).toBe(200);
  });
});

test.describe('unconfirmed press', () => {
  test.use({ lostRequests: ['/?/stolen'], allowedResponses: [{ path: '/', status: 502 }], expectedLog: /^The relay did not confirm/ });

  const reportOf = (page: Page) => page.waitForEvent('console', message => message.text().startsWith('The relay did not confirm'));

  test('a press the relay leaves unanswered is given up after 20 seconds and logged', async ({ page, request }) => {
    const phone = await pairedPhone(page, request);
    await page.clock.install();
    await signInOwner(page, phone.ownerPhone, ownerPassword);
    await expect(button(page, 'stolen')).toBeVisible();
    await page.route('**/?/stolen', () => undefined);
    const sent = page.waitForRequest('**/?/stolen');
    await button(page, 'stolen').click();
    await sent;
    const report = reportOf(page);
    await page.clock.fastForward(20_000);
    await expect(page.locator('#no-answer')).toBeVisible();
    await report;
  });

  test('an error page from the proxy is logged and keeps the buttons', async ({ page, request }) => {
    const phone = await pairedPhone(page, request);
    await signInOwner(page, phone.ownerPhone, ownerPassword);
    await expect(button(page, 'stolen')).toBeVisible();
    await page.route('**/?/stolen', route => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad gateway' }));
    const report = reportOf(page);
    await button(page, 'stolen').click();
    await expect(page.locator('#no-answer')).toBeVisible();
    await report;
    await expect(button(page, 'stolen')).toBeVisible();
  });
});
