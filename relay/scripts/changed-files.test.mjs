import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { crashedMutants, mutationTargets } from './changed-files.mjs';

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

describe('crashedMutants', () => {
  const mutant = (status, line = 1, column = 1, statusReason) => ({
    mutatorName: 'BooleanLiteral',
    status,
    statusReason,
    location: { start: { line, column }, end: { line, column: column + 4 } }
  });

  it('names the place, kind and reason of each mutant whose tests crashed or that did not compile', () => {
    const report = {
      files: {
        'src/a.ts': { mutants: [mutant('Killed'), mutant('RuntimeError', 12, 3, 'Unhandled rejection')] },
        'src/b.ts': { mutants: [mutant('CompileError', 4, 9, 'Unexpected token')] }
      }
    };
    expect(crashedMutants(report)).toEqual([
      'src/a.ts:12:3 BooleanLiteral RuntimeError: Unhandled rejection',
      'src/b.ts:4:9 BooleanLiteral CompileError: Unexpected token'
    ]);
  });

  it('lists exactly the mutants the score leaves out as errors', async () => {
    const status = fc.constantFrom('Killed', 'Survived', 'NoCoverage', 'Timeout', 'Ignored', 'RuntimeError', 'CompileError');
    await fc.assert(
      fc.property(fc.array(fc.array(status)), files => {
        const report = { files: Object.fromEntries(files.map((statuses, index) => [`src/${index}.ts`, { mutants: statuses.map(each => mutant(each)) }])) };
        const errors = files.flat().filter(each => each === 'RuntimeError' || each === 'CompileError');
        expect(crashedMutants(report)).toHaveLength(errors.length);
      })
    );
  });
});
