import { generateKeyPairSync, sign } from 'node:crypto';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isSignedBy, pairingText, readPublicKey, requestText } from './signatures';

const exported = (key: ReturnType<typeof generateKeyPairSync>['publicKey']) => key.export({ type: 'spki', format: 'der' }).toString('base64');
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const signed = (text: string) => sign('sha256', Buffer.from(text), privateKey).toString('base64');

describe('signed text', () => {
  it('covers every part of a request, one per line', () => {
    expect(requestText({ method: 'PUT', path: '/api/v1/example?a=1', phoneId: 'p1', number: '7', body: Buffer.from('abc') })).toBe(
      'RMC1\nPUT\n/api/v1/example?a=1\np1\n7\nba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('covers the code and the key when pairing', () => {
    expect(pairingText('code', 'key')).toBe('RMC1-PAIR\ncode\nkey');
  });
});

describe('readPublicKey', () => {
  it('reads a P-256 key', () => {
    expect(readPublicKey(exported(publicKey)).equals(publicKey)).toBe(true);
  });

  it.each([
    ['another curve', exported(generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey)],
    ['another kind of key', exported(generateKeyPairSync('ed25519').publicKey)],
    ['a key with bytes added', Buffer.concat([Buffer.from(exported(publicKey), 'base64'), Buffer.from([0])]).toString('base64')],
    ['a key with a line break', `${exported(publicKey)}\n`],
    ['a private key', privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')]
  ])('refuses %s', (_, text) => {
    expect(() => readPublicKey(text)).toThrow();
  });

  it('says what is wrong with a key of another curve', () => {
    expect(() => readPublicKey(exported(generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey))).toThrow('not P-256 in base64 SPKI DER');
  });

  it('refuses any text that is not a key', async () => {
    await fc.assert(fc.property(fc.string(), text => {
      expect(() => readPublicKey(text)).toThrow();
    }));
  });
});

describe('isSignedBy', () => {
  it('accepts the signature of exactly that text by that key', async () => {
    await fc.assert(fc.property(fc.string({ unit: 'binary' }), fc.string({ unit: 'binary' }), (text, other) => {
      const signature = signed(text);
      expect(isSignedBy(publicKey, text, signature)).toBe(true);
      expect(isSignedBy(publicKey, other, signature)).toBe(Buffer.from(other).equals(Buffer.from(text)));
    }));
  });

  it('refuses the signature of another key', () => {
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    expect(isSignedBy(other.publicKey, 'text', signed('text'))).toBe(false);
  });

  it('refuses anything that is not a signature', async () => {
    await fc.assert(fc.property(fc.string(), signature => {
      expect(isSignedBy(publicKey, 'text', signature)).toBe(false);
    }));
  });
});
