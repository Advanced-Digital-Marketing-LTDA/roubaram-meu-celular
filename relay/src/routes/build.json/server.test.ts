import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

async function load(commit: string | undefined) {
  vi.resetModules();
  vi.stubEnv('SOURCE_COMMIT', commit);
  return import('./+server');
}

afterEach(() => vi.unstubAllEnvs());

describe('GET /build.json', () => {
  it('reports local when SOURCE_COMMIT is unset', async () => {
    const { GET } = await load(undefined);
    expect(await GET().json()).toEqual({ commit: 'local' });
  });

  it('is prerendered', async () => {
    expect((await load('local')).prerender).toBe(true);
  });

  it('reports any full commit SHA it is given', async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-fA-F0-9]{40}$/), async sha => {
        const { GET } = await load(sha);
        expect(await GET().json()).toEqual({ commit: sha });
      }),
      { numRuns: 20 }
    );
  });

  it('refuses any value that is not a full SHA or local', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1 }).filter(s => s !== 'local' && !/^[a-f0-9]{40}$/i.test(s)),
        async value => {
          await expect(load(value)).rejects.toThrow('SOURCE_COMMIT must be a full GitHub commit SHA or local');
        }
      ),
      { numRuns: 20 }
    );
  });

  it('refuses a SHA with extra characters around it', async () => {
    const sha = 'a'.repeat(40);
    await expect(load(`x${sha}`)).rejects.toThrow();
    await expect(load(`${sha}x`)).rejects.toThrow();
  });
});
