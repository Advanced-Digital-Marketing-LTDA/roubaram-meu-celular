import { matchesGlob } from 'node:path';

/** Changed files the E2E suite covers instead of Stryker: the page shell and Svelte components. */
export const e2eCovered = ['src/app.html', 'src/**/*.svelte'];

const isSource = file => /\.(ts|js|mjs)$/.test(file) && !file.endsWith('.d.ts') && !/\.test\.(ts|mjs)$/.test(file);

/** The files a test sits beside: `name.test.ts` covers `name.ts`, and a route's `server.test.ts` covers `+server.ts`. */
function sourcesOf(test) {
  const plain = test.replace(/\.test\.(ts|mjs)$/, '.$1');
  const slash = plain.lastIndexOf('/');
  return [plain, `${plain.slice(0, slash + 1)}+${plain.slice(slash + 1)}`];
}

/**
 * Decides what a changed-files mutation run covers. Each changed source is mutated, and so is the source a changed test
 * covers, so a weakened test is checked too. Type declarations and E2E-covered files need no mutants. Anything else is
 * returned as uncovered, for the caller to refuse.
 */
export function mutationTargets(changed, exists) {
  const mutate = new Set();
  const uncovered = [];
  for (const file of changed) {
    if (isSource(file)) {
      mutate.add(file);
    } else if (/\.test\.(ts|mjs)$/.test(file)) {
      const source = sourcesOf(file).find(candidate => exists(candidate));
      if (source === undefined) uncovered.push(file);
      else mutate.add(source);
    } else if (!file.endsWith('.d.ts') && !e2eCovered.some(pattern => matchesGlob(file, pattern))) {
      uncovered.push(file);
    }
  }
  return { mutate: [...mutate], uncovered };
}
