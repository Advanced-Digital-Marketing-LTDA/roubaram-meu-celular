import { expect, test as base } from '@playwright/test';

type Options = {
  /** Response statuses a test expects, such as 404 on a missing page; any other status of 400 or more fails it. */
  allowedStatuses: number[];
};

/** Fails any test whose page throws, logs a console error, loses a request or gets an unexpected error response. */
export const test = base.extend<Options & { browserProblems: string[] }>({
  allowedStatuses: [[], { option: true }],
  browserProblems: [
    async ({ page, allowedStatuses }, use) => {
      const problems: string[] = [];
      page.on('pageerror', error => problems.push(`page error: ${error.stack ?? error.message}`));
      page.on('console', message => {
        if (message.type() !== 'error') return;
        const status = /status of (\d{3})/.exec(message.text())?.[1];
        if (status && allowedStatuses.includes(Number(status))) return;
        problems.push(`console error: ${message.text()} at ${message.location().url}`);
      });
      page.on('requestfailed', request => {
        // The browser drops a GET it started on its own, such as the icon or a page preloaded when the pointer rests on a
        // link, once the test moves to the next page. A page or icon that is missing still fails through the response check.
        if (request.method() === 'GET' && request.failure()?.errorText === 'net::ERR_ABORTED') return;
        problems.push(`request failed: ${request.method()} ${request.url()} ${request.failure()?.errorText}`);
      });
      page.on('response', response => {
        if (response.status() >= 400 && !allowedStatuses.includes(response.status())) {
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
