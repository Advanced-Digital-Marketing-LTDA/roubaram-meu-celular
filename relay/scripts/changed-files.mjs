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

/**
 * A pattern that matches one file. Stryker reads each path as a pattern, in which a route's `[id]` would mean one of those
 * letters. It also splits the list at commas and skips a pattern that matches nothing, so names it cannot match are refused.
 */
export function exactPattern(file) {
  if (/[{},*?!|\\]|[+@]\(/.test(file)) throw new Error(`Rename ${file}: Stryker would not match that name exactly, so it would go untested`);
  return file.replace(/[[\]]/g, '[$&]');
}

const scored = new Set(['Killed', 'Timeout', 'Survived', 'NoCoverage']);

/**
 * Lists the mutants Stryker leaves out of the score: those that crashed, did not compile or were ignored by a comment.
 * Without this a run can reach 100% while code goes untested.
 */
export function unscoredMutants(report) {
  return Object.entries(report.files).flatMap(([file, { mutants }]) =>
    mutants
      .filter(({ status }) => !scored.has(status))
      .map(({ location, mutatorName, status, statusReason }) => `${file}:${location.start.line}:${location.start.column} ${mutatorName} ${status}: ${statusReason}`)
  );
}

/**
 * Decides how the gate ends once Stryker has: `report` is the text of Stryker's report, or undefined if it wrote none.
 * Stryker's own failure stands, and a pass also needs a report in which the score counts every mutant.
 */
export function gateOutcome(status, report) {
  const failed = status || 1;
  if (report === undefined) return { status: failed, message: `Stryker ended with status ${status} and wrote no report` };
  let unscored;
  try {
    unscored = unscoredMutants(JSON.parse(report));
  } catch (error) {
    return { status: failed, message: `Stryker ended with status ${status} and its report cannot be read: ${error}` };
  }
  if (unscored.length === 0) return { status };
  return { status: failed, message: `${unscored.length} mutant(s) crashed or were ignored, so the score leaves them out:\n${unscored.join('\n')}` };
}
