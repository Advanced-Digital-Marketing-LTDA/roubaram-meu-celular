// Runs secretlint on every file git tracks in the repo, relay and android, and fails if git lists nothing.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const relay = dirname(dirname(fileURLToPath(import.meta.url)));
const repo = dirname(relay);
const git = '/usr/bin/git';
if (!existsSync(git)) throw new Error(`git was not found at ${git}`);
const secretlint = join(relay, 'node_modules', 'secretlint', 'bin', 'secretlint.js');
if (!existsSync(secretlint)) throw new Error(`secretlint was not found at ${secretlint}; run npm ci first`);

const listed = spawnSync(git, ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' });
if (listed.error) throw listed.error;
if (listed.status !== 0) throw new Error(`git ls-files failed with status ${listed.status}: ${listed.stderr}`);
const files = listed.stdout.split('\0').filter(Boolean);
if (files.length === 0) throw new Error('git ls-files listed no files, so there is nothing to scan');
console.log(`Scanning ${files.length} tracked files for secrets`);

const scan = spawnSync(process.execPath, [secretlint, '--secretlintrc', '.secretlintrc.json', ...files], { cwd: repo, stdio: 'inherit' });
if (scan.error) throw scan.error;
if (scan.signal) throw new Error(`secretlint was stopped by ${scan.signal}`);
process.exit(scan.status);
