import { randomInt } from 'node:crypto';
import { expect, test as base } from '@playwright/test';

type AllowedResponse = { path: string; status: number };

type Options = {
  /** Error responses a test expects, each for one path, such as a 404 on a missing page; any other status of 400 or more fails it. */
  allowedResponses: AllowedResponse[];
  /** Set by a test that cuts the network itself: lost requests, and what the page logs about them, are then expected. */
  losesNetwork: boolean;
};

/** The header by which the proxy in front of the relay tells it a visitor's address. */
export const fromNewAddress = () => ({ 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}` });

const isAllowed = (allowed: AllowedResponse[], url: string, status: number) =>
  allowed.some(response => response.status === status && new URL(url).pathname === response.path);

/** Fails any test whose page throws, logs a console error, loses a request or gets an unexpected error response. */
export const test = base.extend<Options & { browserProblems: string[] }>({
  // Each test is another visitor, so the tests do not use up each other's tries.
  extraHTTPHeaders: ({}, use) => use(fromNewAddress()),
  allowedResponses: [[], { option: true }],
  losesNetwork: [false, { option: true }],
  browserProblems: [
    async ({ page, allowedResponses, losesNetwork, javaScriptEnabled }, use) => {
      const problems: string[] = [];
      page.on('pageerror', error => problems.push(`page error: ${error.stack ?? error.message}`));
      page.on('console', message => {
        if (message.type() !== 'error' || losesNetwork) return;
        const status = /status of (\d{3})/.exec(message.text())?.[1];
        if (status && isAllowed(allowedResponses, message.location().url, Number(status))) return;
        problems.push(`console error: ${message.text()} at ${message.location().url}`);
      });
      page.on('requestfailed', request => {
        // The browser drops a GET it started on its own, such as the icon or a page preloaded when the pointer rests on a
        // link, once the test moves to the next page. A page or icon that is missing still fails through the response check.
        // A fetch or XHR comes from the app's own code, so an aborted one is always a problem.
        const startedByBrowser = !['fetch', 'xhr'].includes(request.resourceType());
        const reason = String(request.failure()?.errorText);
        if (startedByBrowser && `${request.method()} ${reason}` === 'GET net::ERR_ABORTED') return;
        // A browser with JavaScript off blocks each script the page names.
        const isExpected = losesNetwork || (reason === 'csp' && !javaScriptEnabled);
        if (!isExpected) problems.push(`request failed: ${request.method()} ${request.url()} ${reason}`);
      });
      page.on('response', response => {
        if (response.status() >= 400 && !isAllowed(allowedResponses, response.url(), response.status())) {
          problems.push(`response ${response.status()}: ${response.request().method()} ${response.url()}`);
        }
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true }
  ]
});

export { expect };
