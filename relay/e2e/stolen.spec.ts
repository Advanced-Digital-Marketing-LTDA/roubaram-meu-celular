import type { APIResponse, APIRequestContext, Page, Route } from '@playwright/test';
import { requestText } from '../src/lib/server/signatures.js';
import { expect, fromNewAddress, test } from './fixtures.js';
import { newNumber, ownerPassword, pairedPhone } from './parear.js';

const FAKE_SMTP = 'http://127.0.0.1:4331';

type Phone = Awaited<ReturnType<typeof pairedPhone>>;

function askForCommand(request: APIRequestContext, { phoneId, signText }: Phone, number: number, after: number) {
  const path = `/api/v1/command?after=${after}`;
  const signature = signText(requestText({ method: 'GET', path, phoneId, number: String(number), body: Buffer.alloc(0) }));
  return request.get(path, { headers: { 'x-rmc-phone': phoneId, 'x-rmc-number': String(number), 'x-rmc-signature': signature } });
}

const button = (page: Page, action: string) => page.locator(`form[action="?/${action}"] button`);
const status = (page: Page) => page.locator('[data-command]');

const emailTo = (request: APIRequestContext, to: string) => request.get(FAKE_SMTP, { params: { to } });
const codeSentTo = async (request: APIRequestContext, to: string) => String(/\d{6}/.exec(await (await emailTo(request, to)).text()));

async function askForCode(page: Page, phone: string, who: 'contact' | 'ownerCode' = 'contact') {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator(`#${who}Phone`).fill(phone);
  await button(page, who === 'contact' ? 'code' : 'ownerCode').click();
  await expect(page.locator('#code')).toBeVisible();
}

async function sendPassword(page: Page, phone: string, password: string) {
  await page.locator('#ownerPhone').fill(phone);
  await page.locator('#password').fill(password);
  await button(page, 'owner').click();
}

/** Once the page has a later answer, it has dealt with every earlier one. */
const settled = (page: Page) => page.evaluate(async () => (await fetch('/healthz')).text());

/** Pairs a phone and signs its owner in. */
async function signedInOwner(page: Page, request: APIRequestContext) {
  const phone = await pairedPhone(page, request);
  await page.goto('/', { waitUntil: 'networkidle' });
  await sendPassword(page, phone.ownerPhone, ownerPassword);
  await expect(button(page, 'stolen')).toBeVisible();
  return phone;
}

test('only the contact gets an email, signs in with it, and starts and stops stolen mode on a waiting phone', async ({ page, request }) => {
  const phone = await pairedPhone(page, request);
  await askForCode(page, phone.ownerPhone);
  for (const address of [phone.ownerEmail, phone.ownerOtherEmails, phone.contactEmail]) expect((await emailTo(request, address)).status()).toBe(404);
  await askForCode(page, phone.contactPhone);
  await page.locator('#code').fill(await codeSentTo(request, phone.contactEmail));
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

test.describe('a wrong password for a stop', () => {
  test.use({ allowedResponses: [{ path: '/', status: 403 }] });

  test('an owner without a contact signs in with a code from their other email, and stops with the password and another code', async ({ page, request }) => {
    const phone = await pairedPhone(page, request, { contactName: '', contactPhone: '', contactWhatsapp: '', contactEmail: '' });
    await askForCode(page, phone.ownerPhone, 'ownerCode');
    await page.locator('#code').fill(await codeSentTo(request, phone.ownerOtherEmails));
    await button(page, 'ownerEnter').click();
    await button(page, 'stolen').click();
    await expect(status(page)).toHaveAttribute('data-command', 'stolen');
    await button(page, 'askStop').click();
    await expect(page.locator('#stopPassword')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const code = await codeSentTo(request, phone.ownerOtherEmails);
    const stopWith = async (password: string) => {
      await page.locator('#stopPassword').fill(password);
      await page.locator('#code').fill(code);
      await button(page, 'ownerStop').click();
    };
    await stopWith('outra senha');
    await expect(page.locator('#stopPassword')).toHaveAccessibleDescription(/\w/);
    await stopWith(ownerPassword);
    await expect(status(page)).toHaveAttribute('data-command', 'stop');
    await expect(page.locator('#stopPassword')).toHaveCount(0);
    expect((await emailTo(request, phone.ownerEmail)).status()).toBe(404);
    expect(await (await askForCommand(request, phone, 1, 0)).json()).toMatchObject({ command: 'stop' });
  });
});

test('the owner signs in by password from any phone, and cannot stop at once', async ({ page, request }) => {
  const phone = await signedInOwner(page, request);
  await expect(button(page, 'stop')).toHaveCount(0);
  await expect(button(page, 'stolen')).toHaveAccessibleDescription(/\w/);
  await button(page, 'stolen').click();
  await expect(status(page)).toHaveAttribute('data-command', 'stolen');
  expect(await (await askForCommand(request, phone, 1, 0)).json()).toMatchObject({ command: 'stolen' });
});

test('a stranger who uses up their tries does not lock the owner out', async ({ page, request, playwright, baseURL }) => {
  const phone = await pairedPhone(page, request);
  const stranger = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { ...fromNewAddress(), origin: String(baseURL) } });
  const guess = { form: { phone: phone.ownerPhone, password: 'outra senha' }, headers: { accept: 'text/html' } };
  for (const refusal of [...Array<number>(10).fill(403), 429]) expect((await stranger.post('/?/owner', guess)).status()).toBe(refusal);
  await stranger.dispose();
  await page.goto('/', { waitUntil: 'networkidle' });
  await sendPassword(page, phone.ownerPhone, ownerPassword);
  await expect(button(page, 'stolen')).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the owner can still say it was stolen', async ({ page, request }) => {
    await signedInOwner(page, request);
    await button(page, 'stolen').click();
    await expect(status(page)).toHaveAttribute('data-command', 'stolen');
  });
});

test.describe('refusals', () => {
  // Playwright takes a list of objects for a value and its options, so the options are given too.
  test.use({ allowedResponses: [[{ path: '/', status: 401 }, { path: '/', status: 403 }], { scope: 'test' }], lostRequests: ['/phones.json'], expectedLog: /^(TypeError: Failed to fetch|The relay did not confirm)/ });

  test('an overtaken refresh changes nothing, and after signing out no answer or wrong password brings the phones back', async ({ page, request }) => {
    await page.clock.install();
    const { ownerPhone } = await signedInOwner(page, request);
    await button(page, 'stolen').click();
    await expect(status(page)).toHaveAttribute('data-command', 'stolen');
    const held: { route: Route; response: Promise<APIResponse> }[] = [];
    await page.route('**/phones.json', route => { held.push({ route, response: route.fetch() }); });
    const count = () => held.length;
    const waiting = expect.poll(count);
    await page.clock.runFor(20_000);
    await waiting.toBe(4);
    const [first, second, answered, lost] = held;
    // The page may correct itself at its next refresh, so the counts of the message must not wait.
    await answered.route.fulfill({ response: await answered.response });
    await first.route.abort();
    await settled(page);
    expect(await page.locator('#offline').count()).toBe(0);
    await lost.route.abort();
    await expect(page.locator('#offline')).toBeVisible();
    await second.route.abort();
    await settled(page);
    expect(await page.locator('#offline').count()).toBe(1);

    await page.clock.runFor(15_000);
    await expect.poll(count).toBe(7);
    const [older, failed, newest] = held.slice(4);
    await failed.route.abort();
    await settled(page);
    await older.route.fulfill({ response: await older.response });
    await settled(page);
    expect(await page.locator('#offline').count()).toBe(1);

    await button(page, 'signOut').click();
    await expect(page.locator('#ownerPhone')).toBeVisible();
    await newest.route.fulfill({ response: await newest.response });
    await page.unroute('**/phones.json');
    await settled(page);
    await expect(page.locator('[data-phone]')).toHaveCount(0);

    await sendPassword(page, ownerPhone, 'outra senha');
    await expect(page.locator('#owner-problem')).toBeVisible();
    const wrongFields = page.locator('input[aria-invalid="true"]');
    await expect(wrongFields).toHaveCount(2);
    await expect(page.locator('#password')).toHaveAccessibleDescription(/\w/);
    await expect(page.locator('#ownerPhone')).toHaveValue(ownerPhone);
    await expect(page.locator('[data-phone]')).toHaveCount(0);

    await page.locator('#contactPhone').fill(newNumber());
    await button(page, 'code').click();
    await page.locator('#code').fill('0');
    await button(page, 'contact').click();
    await expect(wrongFields).toHaveId('code');
    await expect(page.locator('#code')).toHaveAccessibleDescription(/\w/);

    await sendPassword(page, ownerPhone, ownerPassword);
    await expect(status(page)).toHaveAttribute('data-command', 'stolen');
    expect(await page.locator('#offline').count()).toBe(0);
  });

  test('a button pressed after the session ended says so and asks to sign in again', async ({ page, request }) => {
    const phone = await signedInOwner(page, request);
    await page.context().clearCookies();
    await button(page, 'stolen').click();
    await expect(page.locator('#signed-out')).toBeVisible();
    await expect(page.locator('[data-phone]')).toHaveCount(0);

    await sendPassword(page, phone.ownerPhone, ownerPassword);
    await expect(button(page, 'stolen')).toBeVisible();
  });
});

test.describe('no answer', () => {
  test.use({ allowedResponses: [[{ path: '/', status: 403 }, { path: '/', status: 502 }], { scope: 'test' }], lostRequests: ['/?/stolen', '/?/signOut', '/phones.json'], expectedLog: /^(TypeError: Failed to fetch|The relay did not confirm)/ });

  test('a press without an answer says so until the page sees that it went through, and a lost refresh does not stop the page', async ({ page, request }) => {
    const phone = await signedInOwner(page, request);

    await page.route('**/?/stolen', route => route.abort());
    await button(page, 'stolen').click();
    await expect(page.locator('#no-answer')).toBeVisible();
    await expect(status(page)).toHaveCount(0);
    await page.unroute('**/?/stolen');
    // The relay gets the form, but the page never gets the answer.
    await page.route(/\/\?\/(stolen|signOut)$/, async route => {
      await route.fetch();
      await route.abort();
    });
    await button(page, 'stolen').click();
    await expect(status(page)).toHaveAttribute('data-received', 'false', { timeout: 10_000 });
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

    await button(page, 'signOut').click();
    await expect(page.locator('#ownerPhone')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#no-answer')).toHaveCount(0);
  });

  test('a press for a phone that is no longer theirs says it was refused, with the id in the log, and one lost at the proxy that nobody confirmed it', async ({ page, request }) => {
    await signedInOwner(page, request);
    await button(page, 'stolen').evaluate((pressed: HTMLButtonElement) => { pressed.value = 'none'; });
    await button(page, 'stolen').click();
    await expect(page.locator('#refused code')).toHaveText(/^[0-9a-f-]{36}$/);
    await expect(page.locator('#no-answer')).toHaveCount(0);

    await page.route('**/?/stolen', route => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad gateway' }));
    const report = page.waitForEvent('console', message => message.text().startsWith('The relay did not confirm'));
    await button(page, 'stolen').click();
    await expect(page.locator('#no-answer')).toBeVisible();
    await expect(page.locator('#refused')).toHaveCount(0);
    await report;
    await expect(button(page, 'stolen')).toBeVisible();
  });

  test('a press the relay leaves unanswered is given up after 20 seconds and logged', async ({ page, request }) => {
    await page.clock.install();
    await signedInOwner(page, request);
    await page.route('**/?/stolen', () => undefined);
    const sent = page.waitForRequest('**/?/stolen');
    await button(page, 'stolen').click();
    await sent;
    const report = page.waitForEvent('console');
    await page.clock.fastForward(20_000);
    await expect(page.locator('#no-answer')).toBeVisible();
    expect((await report).text()).toMatch(/^The relay did not confirm/);
  });
});
