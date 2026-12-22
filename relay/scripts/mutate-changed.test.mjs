import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('mutate-changed.mjs', import.meta.url));
const mutant = status => ({ mutatorName: 'BooleanLiteral', status, statusReason: 'the reason', location: { start: { line: 3, column: 5 } } });
const reportOf = (...statuses) => ({ files: { 'src/a.ts': { mutants: statuses.map(mutant) } } });

let relay;

function put(file, text) {
  mkdirSync(dirname(join(relay, file)), { recursive: true });
  writeFileSync(join(relay, file), text);
}

/** Puts a stand-in for Stryker in the relay folder, which notes its arguments, writes the report if any, and exits. */
function putStryker({ report, status = 0 }) {
  const write = report ? `fs.mkdirSync('reports/mutation', { recursive: true }); fs.writeFileSync('reports/mutation/mutation.json', ${JSON.stringify(JSON.stringify(report))});` : '';
  put(
    'node_modules/@stryker-mutator/core/bin/stryker.js',
    `const fs = require('node:fs'); fs.writeFileSync('arguments.json', JSON.stringify(process.argv.slice(2))); ${write} process.exit(${status});`
  );
}

const run = (...options) => spawnSync(process.execPath, [script, ...options], { cwd: relay, encoding: 'utf8' });

function git(...options) {
  const { status, stderr, stdout } = spawnSync('/usr/bin/git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...options], { cwd: relay, encoding: 'utf8' });
  expect(status, stderr).toBe(0);
  return stdout.trim();
}

beforeEach(() => {
  relay = mkdtempSync(join(tmpdir(), 'mutate-changed-'));
});

afterEach(() => {
  rmSync(relay, { recursive: true });
});

describe('mutate-changed --all', () => {
  it('passes when every mutant was killed', () => {
    putStryker({ report: reportOf('Killed', 'Killed') });
    expect(run('--all').status).toBe(0);
  });

  it.each(['RuntimeError', 'CompileError', 'Ignored'])('fails and names the mutant when Stryker passes with one that ended as %s', status => {
    putStryker({ report: reportOf('Killed', status) });
    const result = run('--all');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`src/a.ts:3:5 BooleanLiteral ${status}: the reason`);
  });

  it("keeps Stryker's own failure and still names the mutants the score leaves out", () => {
    putStryker({ report: reportOf('Survived', 'RuntimeError'), status: 3 });
    const result = run('--all');
    expect(result.status).toBe(3);
    expect(result.stderr).toContain('src/a.ts:3:5 BooleanLiteral RuntimeError: the reason');
  });

  it("keeps Stryker's own failure when it stopped before writing a report", () => {
    putStryker({ status: 3 });
    expect(run('--all').status).toBe(3);
  });

  it("fails when Stryker passes without a report, instead of reading an earlier run's", () => {
    put('reports/mutation/mutation.json', JSON.stringify(reportOf('Killed')));
    putStryker({});
    expect(run('--all').status).toBe(1);
  });

  it('refuses extra arguments instead of ignoring them', () => {
    putStryker({ report: reportOf('Killed') });
    expect(run('--all', '--mutate', 'src/a.ts').status).toBe(1);
    expect(existsSync(join(relay, 'arguments.json'))).toBe(false);
  });
});

describe('mutate-changed against a base commit', () => {
  function changeRoute() {
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'base');
    const base = git('rev-parse', 'HEAD');
    put('src/routes/[id]/+server.ts', 'export const a = true;\n');
    git('add', 'src');
    git('commit', '-q', '-m', 'change');
    return base;
  }

  it('hands Stryker the changed route as a pattern that matches it', () => {
    const base = changeRoute();
    putStryker({ report: reportOf('Killed') });
    expect(run(base).status).toBe(0);
    expect(JSON.parse(readFileSync(join(relay, 'arguments.json'), 'utf8')).slice(-2)).toEqual(['--mutate', 'src/routes/[[]id[]]/+server.ts']);
  });

  it('fails when a mutant of a changed file crashed', () => {
    const base = changeRoute();
    putStryker({ report: reportOf('RuntimeError') });
    expect(run(base).status).toBe(1);
  });
});
