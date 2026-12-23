import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { hashPassword, isPassword, matchesPassword } from './passwords';

it.each([['a'.repeat(8), true], ['a'.repeat(100), true], ['a'.repeat(7), false], ['a'.repeat(101), false], [null, false], [12345678, false]])('takes %j as a password: %s', (value, expected) => {
  expect(isPassword(value)).toBe(expected);
});

it('matches only the password that was hashed, and salts each hash', async () => {
  const [first, second] = await Promise.all([hashPassword('segredo longo'), hashPassword('segredo longo')]);
  expect(first).not.toBe(second);
  expect(first).not.toContain('segredo');
  expect(await matchesPassword('segredo longo', first)).toBe(true);
  expect(await matchesPassword('Segredo longo', first)).toBe(false);
  expect(await matchesPassword('segredo longo', undefined)).toBe(false);
});

it('still matches a hash that was stored before', async () => {
  expect(await matchesPassword('segredo longo', 'AQEBAQEBAQEBAQEBAQEBAQ==:ynPFT3LnYoj+yxUIOfd3NofqAu71II8dxALJG206NvQ=')).toBe(true);
});

it('matches an accented password in both forms a keyboard can send', async () => {
  expect(await matchesPassword('coração'.normalize('NFD'), await hashPassword('coração'.normalize('NFC')))).toBe(true);
});

it('takes a password or not whichever form the keyboard sends', async () => {
  const typed = fc.string({ unit: fc.constantFrom('a', 'ç', 'ã', 'é'), minLength: 1, maxLength: 110 });
  await fc.assert(fc.property(typed, password => {
    const taken = password.length >= 8 && password.length <= 100;
    expect(isPassword(password.normalize('NFC'))).toBe(taken);
    expect(isPassword(password.normalize('NFD'))).toBe(taken);
  }));
});
