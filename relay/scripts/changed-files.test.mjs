import { matchesGlob } from 'node:path';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { exactPattern, gateOutcome, mutationTargets, unscoredMutants } from './changed-files.mjs';

const existing = files => file => files.includes(file);

describe('mutationTargets', () => {
  it('asks exists about the path alone', () => {
    const exists = (...args) => args.length === 1 && args[0] === 'src/a.ts';
    expect(mutationTargets(['src/a.test.ts'], exists)).toEqual({ mutate: ['src/a.ts'], uncovered: [] });
  });

  it('mutates a changed TypeScript or JavaScript source file', () => {
    expect(mutationTargets(['src/lib/server/log.ts', 'src/lib/a.js', 'scripts/changed-files.mjs'], existing([]))).toEqual({
      mutate: ['src/lib/server/log.ts', 'src/lib/a.js', 'scripts/changed-files.mjs'],
      uncovered: []
    });
  });

  it('mutates the source a changed test covers, next to it or as the route file', () => {
    const files = ['src/hooks.server.ts', 'src/routes/healthz/+server.ts'];
    expect(mutationTargets(['src/hooks.server.test.ts', 'src/routes/healthz/server.test.ts'], existing(files))).toEqual({
      mutate: ['src/hooks.server.ts', 'src/routes/healthz/+server.ts'],
      uncovered: []
    });
  });

  it('refuses a changed test whose source cannot be found', () => {
    expect(mutationTargets(['src/gone.test.ts'], existing([]))).toEqual({ mutate: [], uncovered: ['src/gone.test.ts'] });
  });

  it('skips type declarations and the files the E2E suite covers', () => {
    expect(mutationTargets(['src/app.d.ts', 'src/app.html', 'src/routes/+error.svelte'], existing([]))).toEqual({ mutate: [], uncovered: [] });
  });

  it('refuses any other changed file', () => {
    expect(mutationTargets(['src/lib/data.json', 'src/lib/style.css'], existing([]))).toEqual({ mutate: [], uncovered: ['src/lib/data.json', 'src/lib/style.css'] });
  });

  it('reads only the end of a name, so .d.ts or .test.ts in the middle of one changes nothing', () => {
    const everything = () => true;
    expect(mutationTargets(['src/lib/old.d.ts-shim.ts', 'src/lib/my.test.ts-helpers.ts'], everything).mutate).toEqual([
      'src/lib/old.d.ts-shim.ts',
      'src/lib/my.test.ts-helpers.ts'
    ]);
    expect(mutationTargets(['src/a.test.ts.test.ts'], existing(['src/a.test.ts.ts'])).mutate).toEqual(['src/a.test.ts.ts']);
    expect(mutationTargets(['src/notes.test.ts.json'], everything)).toEqual({ mutate: [], uncovered: ['src/notes.test.ts.json'] });
  });

  it('lists each source once, however many of its files changed', async () => {
    await fc.assert(
      fc.property(fc.array(fc.constantFrom('src/hooks.server.ts', 'src/hooks.server.test.ts'), { minLength: 1 }), changed => {
        expect(mutationTargets(changed, existing(['src/hooks.server.ts'])).mutate).toEqual(['src/hooks.server.ts']);
      })
    );
  });
});

describe('exactPattern', () => {
  it('matches a route file with parameters in its path, and only that file', () => {
    const pattern = exactPattern('src/routes/[[lang]]/[id]/[...rest]/+server.ts');
    expect(matchesGlob('src/routes/[[lang]]/[id]/[...rest]/+server.ts', pattern)).toBe(true);
    expect(matchesGlob('src/routes/l/i/r/+server.ts', pattern)).toBe(false);
  });

  it('leaves a path without parameters as it is', () => {
    expect(exactPattern('src/routes/(app)/+server.ts')).toBe('src/routes/(app)/+server.ts');
  });

  it('refuses a name that Stryker would read as other files, because they would be tested in its place', () => {
    for (const name of ['{b,c}', 'a{b', 'a}b', 'a,b', 'a*b', 'a?b', 'a!b', 'a\\b', 'a|b', 'a+(b)', 'a@(b)']) {
      expect(() => exactPattern(`src/${name}.ts`)).toThrow(`Rename src/${name}.ts: Stryker would not match that name exactly`);
    }
  });

  it('gives a pattern that matches its own file and no other, for every name it takes', async () => {
    const name = fc.string({ unit: fc.constantFrom(...'ab.-+@^$()[]{},*?!|\\'), minLength: 1, maxLength: 6 }).map(text => `src/${text}.ts`);
    const taken = name.filter(file => {
      try {
        return Boolean(exactPattern(file));
      } catch {
        return false;
      }
    });
    await fc.assert(
      fc.asyncProperty(taken, name, async (file, other) => {
        const pattern = exactPattern(file);
        expect(pattern).not.toContain(',');
        expect(matchesGlob(file, pattern)).toBe(true);
        expect(matchesGlob(other, pattern)).toBe(other === file);
      }),
      { numRuns: 1000 }
    );
  });
});

describe('unscoredMutants', () => {
  const mutant = (status, line = 1, column = 1, statusReason) => ({
    mutatorName: 'BooleanLiteral',
    status,
    statusReason,
    location: { start: { line, column }, end: { line, column: column + 4 } }
  });

  it('names the place, kind and reason of each mutant that crashed, did not compile or was ignored', () => {
    const report = {
      files: {
        'src/a.ts': { mutants: [mutant('Killed'), mutant('RuntimeError', 12, 3, 'Unhandled rejection')] },
        'src/b.ts': { mutants: [mutant('CompileError', 4, 9, 'Unexpected token'), mutant('Ignored', 7, 2, 'Too hard')] }
      }
    };
    expect(unscoredMutants(report)).toEqual([
      'src/a.ts:12:3 BooleanLiteral RuntimeError: Unhandled rejection',
      'src/b.ts:4:9 BooleanLiteral CompileError: Unexpected token',
      'src/b.ts:7:2 BooleanLiteral Ignored: Too hard'
    ]);
  });

  it('lists every mutant except those the score counts, whatever other status it has', async () => {
    const scored = ['Killed', 'Timeout', 'Survived', 'NoCoverage'];
    const status = fc.oneof(fc.constantFrom(...scored, 'Ignored', 'Pending', 'RuntimeError', 'CompileError'), fc.string());
    await fc.assert(
      fc.property(fc.array(status), statuses => {
        const report = { files: { 'src/a.ts': { mutants: statuses.map((each, index) => mutant(each, index + 1)) } } };
        const places = unscoredMutants(report).map(entry => entry.split(' ')[0]);
        expect(places).toEqual(statuses.flatMap((each, index) => (scored.includes(each) ? [] : [`src/a.ts:${index + 1}:1`])));
      })
    );
  });
});

describe('gateOutcome', () => {
  const reportOf = (...statuses) =>
    JSON.stringify({ files: { 'src/a.ts': { mutants: statuses.map(status => ({ mutatorName: 'BooleanLiteral', status, statusReason: 'why', location: { start: { line: 3, column: 5 } } })) } } });

  it('passes without a message when Stryker passed and the score counts every mutant', () => {
    expect(gateOutcome(0, reportOf('Killed', 'Timeout'))).toEqual({ status: 0 });
  });

  it("keeps Stryker's own failure", () => {
    expect(gateOutcome(3, reportOf('Survived'))).toEqual({ status: 3 });
  });

  it.each([
    [0, 1],
    [3, 3]
  ])('names each mutant the score leaves out when Stryker ended with %i, and ends with %i', (stryker, status) => {
    expect(gateOutcome(stryker, reportOf('RuntimeError', 'Killed', 'Ignored'))).toEqual({
      status,
      message: '2 mutant(s) crashed or were ignored, so the score leaves them out:\nsrc/a.ts:3:5 BooleanLiteral RuntimeError: why\nsrc/a.ts:3:5 BooleanLiteral Ignored: why'
    });
  });

  it.each([
    [0, 1],
    [3, 3]
  ])('says so when Stryker ended with %i and wrote no report, and ends with %i', (stryker, status) => {
    expect(gateOutcome(stryker, undefined)).toEqual({ status, message: `Stryker ended with status ${stryker} and wrote no report` });
  });

  it.each([
    [0, 1],
    [3, 3]
  ])('says why a broken report cannot be read when Stryker ended with %i, and ends with %i', (stryker, status) => {
    for (const broken of ['{"files":', '{}']) {
      const outcome = gateOutcome(stryker, broken);
      expect(outcome.status).toBe(status);
      expect(outcome.message).toMatch(new RegExp(`^Stryker ended with status ${stryker} and its report cannot be read: \\w*Error: .`));
    }
  });
});
