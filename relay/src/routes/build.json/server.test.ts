import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

async function load(commit: string | undefined) {
  vi.resetModules();
  vi.stubEnv('SOURCE_COMMIT', commit);
  return import('./+server');
}

afterEach(() => vi.unstubAllEnvs());

describe('GET /build.json', () => {
  it('refuses to build when SOURCE_COMMIT is unset', async () => {
    await expect(load(undefined)).rejects.toThrow('SOURCE_COMMIT must be a full GitHub commit SHA or local');
  });

  it('reports local when SOURCE_COMMIT is local', async () => {
    const { GET } = await load('local');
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
        fc.string().filter(s => s !== 'local' && !/^[a-fA-F0-9]{40}$/.test(s)),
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
