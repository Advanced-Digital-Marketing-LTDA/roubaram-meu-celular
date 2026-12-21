import { expect, test } from './fixtures.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('home page loads and fits the viewport', async ({ page }) => {
  const response = await page.goto('/', { waitUntil: 'networkidle' });
  expect(response?.status()).toBe(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('health endpoint answers ok without caching', async ({ request }) => {
  const response = await request.get('/healthz');
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('no-store');
  expect((await response.text()).trim()).toBe('ok');
});

test('build marker reports the commit the image was built from', async ({ request }) => {
  const expected = process.env.EXPECTED_COMMIT;
  if (!expected) throw new Error('Set EXPECTED_COMMIT to the commit the image was built from');
  const response = await request.get('/build.json');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ commit: expected });
});

test('robots.txt keeps every crawler off the whole site', async ({ request }) => {
  const response = await request.get('/robots.txt');
  expect(response.status()).toBe(200);
  // Splits the file into groups. A crawler follows only its own named group, so every group must keep it off the site.
  const groups: { agents: string[]; rules: { field: string; value: string }[] }[] = [];
  let inRules = true;
  for (const raw of (await response.text()).split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [field, ...rest] = line.split(':');
    const name = field.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (name === 'user-agent') {
      if (inRules) groups.push({ agents: [], rules: [] });
      inRules = false;
      groups.at(-1)?.agents.push(value);
    } else {
      inRules = true;
      groups.at(-1)?.rules.push({ field: name, value });
    }
  }
  expect(groups.flatMap(group => group.agents)).toContain('*');
  for (const group of groups) {
    expect(group.rules, `rules for ${group.agents.join(', ')}`).toContainEqual({ field: 'disallow', value: '/' });
    expect(group.rules.filter(rule => rule.field === 'allow' && rule.value !== '')).toEqual([]);
  }
});

test.describe('missing page', () => {
  test.use({ allowedResponses: [{ path: '/nao-existe', status: 404 }] });

  test('returns 404 with a new error id each time, and its link goes home without reloading the page', async ({ page }) => {
    const response = await page.goto('/nao-existe', { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(404);
    const first = await page.locator('main code').textContent();
    expect(first).toMatch(UUID_V4);

    await page.reload({ waitUntil: 'networkidle' });
    const second = await page.locator('main code').textContent();
    expect(second).toMatch(UUID_V4);
    expect(second).not.toBe(first);

    const documentLoads: string[] = [];
    page.on('request', request => {
      if (request.resourceType() === 'document') documentLoads.push(request.url());
    });
    await page.locator('main a[href="/"]').click();
    await expect(page).toHaveURL('/');
    expect(documentLoads).toEqual([]);
  });
});

test.describe('browser problem checks', () => {
  // The fixture must fail a test whose page aborts its own fetch; test.fail() turns that expected failure green.
  test.fail();

  test('an aborted fetch from the page fails the test', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const outcome = await page.evaluate(async () => {
      const controller = new AbortController();
      const request = fetch('/healthz', { signal: controller.signal });
      controller.abort();
      return request.then(
        () => 'answered',
        (error: unknown) => (error instanceof DOMException ? error.name : 'other error')
      );
    });
    expect(outcome).toBe('AbortError');
  });
});
