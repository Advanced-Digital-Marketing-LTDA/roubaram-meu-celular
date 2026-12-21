import * as fc from 'fast-check';
import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';
import { qrPath } from './qr';

describe('qrPath', () => {
  it('draws exactly the dark squares of the QR code, with the 4-square margin scanners need', async () => {
    await fc.assert(fc.property(fc.string({ minLength: 1, maxLength: 120 }), text => {
      const { size, path } = qrPath(text);
      const drawn = [...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)];
      expect(drawn.map(square => square[0]).join('')).toBe(path);
      const dark = new Set(drawn.map(([, x, y]) => `${x},${y}`));
      const expected = encode(text, { ecc: 'M', border: 4 });
      expect(size).toBe(expected.size);
      expect(dark.size).toBe(drawn.length);
      expected.data.forEach((row, y) => row.forEach((isDark, x) => expect(dark.has(`${x},${y}`)).toBe(isDark)));
    }), { numRuns: 20 });
  });
});
