// Runs Stryker on the relay source files a pull request changes, and on the sources of its changed tests, and fails if
// any mutant in them survives or a changed file is neither mutated nor covered by the E2E suite.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unmutated } from '../stryker.config.mjs';
import { mutationTargets } from './changed-files.mjs';

// The gate (this script and its Stryker configs) can sit apart from the code it tests: CI runs the base branch's copy, so a
// pull request cannot weaken the gate that checks it. The code under test is the relay folder the script is started in.
const gate = dirname(dirname(fileURLToPath(import.meta.url)));
const relay = process.cwd();
const base = process.argv[2];
if (!base) throw new Error('Pass the base commit or branch to compare against, for example origin/main');
// A base that starts with a dash would reach git as an option, so only plain ref names are taken.
if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(base)) throw new Error(`Not a branch or commit name: ${JSON.stringify(base)}`);
// Fixed paths, not a PATH lookup, so a writable folder on PATH cannot swap the programs this script runs.
const git = '/usr/bin/git';
if (!existsSync(git)) throw new Error(`git was not found at ${git}`);
const stryker = join(relay, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
if (!existsSync(stryker)) throw new Error(`Stryker was not found at ${stryker}; run this from the relay folder after npm ci`);
const config = join(gate, 'stryker.changed.config.mjs');
const diff = spawnSync(git, ['diff', '--name-only', '--diff-filter=AMR', '--relative', `${base}...HEAD`, '--', 'src', 'scripts'], { cwd: relay, encoding: 'utf8' });
if (diff.error) throw diff.error;
if (diff.status !== 0) throw new Error(`git diff ${base}...HEAD failed with status ${diff.status}: ${diff.stderr}`);
const changed = diff.stdout.split('\n').filter(Boolean);
const { mutate, uncovered } = mutationTargets(changed, file => existsSync(join(relay, file)));
if (uncovered.length > 0) {
  throw new Error(`${uncovered.length} changed file(s) are neither mutation tested nor covered by the E2E suite:\n${uncovered.join('\n')}`);
}
// Entry scripts that only wire modules together are exempt, as in stryker.config.mjs.
const files = mutate.filter(file => !unmutated.some(pattern => matchesGlob(file, pattern)));
if (files.length === 0) {
  console.log('No changed source files to mutate.');
  process.exit(0);
}
console.log(`Mutating ${files.length} changed file(s):\n${files.join('\n')}`);
const run = spawnSync(process.execPath, [stryker, 'run', config, '--mutate', files.join(',')], { cwd: relay, stdio: 'inherit' });
if (run.error) throw run.error;
if (run.signal) throw new Error(`Stryker was stopped by ${run.signal}`);
process.exit(run.status);
