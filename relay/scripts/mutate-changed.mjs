// Runs Stryker on the relay source files a pull request changes, and on the sources of its changed tests, and fails if
// any mutant in them survives or is left out of the score, or a changed file is neither mutated nor covered by the E2E suite. With --all it
// runs Stryker on every source file instead.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import config, { unmutated } from '../stryker.config.mjs';
import { exactPattern, mutationTargets, unscoredMutants } from './changed-files.mjs';

// The gate (this script and its Stryker configs) can sit apart from the code it tests: CI runs the base branch's copy, so a
// pull request cannot weaken the gate that checks it. The code under test is the relay folder the script is started in.
const gate = dirname(dirname(fileURLToPath(import.meta.url)));
const relay = process.cwd();
const stryker = join(relay, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
if (!existsSync(stryker)) throw new Error(`Stryker was not found at ${stryker}; run this from the relay folder after npm ci`);

/** Runs Stryker and ends the script: with Stryker's own status if it failed, or 1 if the score leaves any mutant out. */
function mutate(...options) {
  const report = join(relay, config.jsonReporter.fileName);
  // An earlier run's report must not be read as this run's.
  rmSync(report, { force: true });
  const run = spawnSync(process.execPath, [stryker, 'run', ...options], { cwd: relay, stdio: 'inherit' });
  if (run.error) throw run.error;
  if (run.signal) throw new Error(`Stryker was stopped by ${run.signal}`);
  // Stryker can fail before it writes a report, and then its own output says why.
  if (run.status !== 0 && !existsSync(report)) process.exit(run.status);
  const unscored = unscoredMutants(JSON.parse(readFileSync(report, 'utf8')));
  if (unscored.length > 0) console.error(`${unscored.length} mutant(s) crashed or were ignored, so the score leaves them out:\n${unscored.join('\n')}`);
  process.exit(run.status || (unscored.length > 0 ? 1 : 0));
}

if (process.argv.length > 3) throw new Error(`Pass one argument, not ${process.argv.length - 2}: ${process.argv.slice(2).join(' ')}`);
const base = process.argv[2];
if (base === '--all') mutate(join(gate, 'stryker.config.mjs'));
if (!base) throw new Error('Pass the base commit or branch to compare against, for example origin/main, or --all');
// A base that starts with a dash would reach git as an option, so only plain ref names are taken.
if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(base)) throw new Error(`Not a branch or commit name: ${JSON.stringify(base)}`);
// Fixed paths, not a PATH lookup, so a writable folder on PATH cannot swap the programs this script runs.
const git = '/usr/bin/git';
if (!existsSync(git)) throw new Error(`git was not found at ${git}`);
const diff = spawnSync(git, ['diff', '--name-only', '--diff-filter=AMR', '--relative', `${base}...HEAD`, '--', 'src', 'scripts'], { cwd: relay, encoding: 'utf8' });
if (diff.error) throw diff.error;
if (diff.status !== 0) throw new Error(`git diff ${base}...HEAD failed with status ${diff.status}: ${diff.stderr}`);
const changed = diff.stdout.split('\n').filter(Boolean);
const { mutate: targets, uncovered } = mutationTargets(changed, file => existsSync(join(relay, file)));
if (uncovered.length > 0) {
  throw new Error(`${uncovered.length} changed file(s) are neither mutation tested nor covered by the E2E suite:\n${uncovered.join('\n')}`);
}
// Entry scripts that only wire modules together are exempt, as in stryker.config.mjs.
const files = targets.filter(file => !unmutated.some(pattern => matchesGlob(file, pattern)));
if (files.length === 0) {
  console.log('No changed source files to mutate.');
  process.exit(0);
}
console.log(`Mutating ${files.length} changed file(s):\n${files.join('\n')}`);
mutate(join(gate, 'stryker.changed.config.mjs'), '--mutate', files.map(exactPattern).join(','));
