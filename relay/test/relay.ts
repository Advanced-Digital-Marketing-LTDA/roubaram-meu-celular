import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, vi } from 'vitest';
import { database } from '#lib/server/database.js';

/** Gives the tests of a file a database of their own, closed and removed when they end. */
export function useDatabase() {
  const dir = mkdtempSync(join(tmpdir(), 'rmc-'));
  beforeAll(() => { vi.stubEnv('DATA_DIR', dir); });
  afterAll(() => {
    database().close();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true });
  });
}
