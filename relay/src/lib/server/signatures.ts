import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto';

export interface SignedParts {
  method: string;
  /** Path and query, as sent. */
  path: string;
  phoneId: string;
  number: string;
  body: Uint8Array;
}

export const sha256Hex = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

/** The text a phone signs for each request. The Android app builds the same one. */
export function requestText({ method, path, phoneId, number, body }: SignedParts): string {
  return ['RMC1', method, path, phoneId, number, sha256Hex(body)].join('\n');
}

/** The text a phone signs to prove, while pairing, that it holds the private key. */
export function pairingText(code: string, publicKey: string): string {
  return ['RMC1-PAIR', code, publicKey].join('\n');
}

/** Reads a P-256 public key written as base64 SPKI DER, or gives null when it is anything else or written any other way. */
export function readPublicKey(base64: string): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'spki' });
    const canonical = key.export({ format: 'der', type: 'spki' }).toString('base64') === base64;
    return canonical && key.export({ format: 'jwk' }).crv === 'P-256' ? key : null;
  } catch {
    // Node throws on bytes that are no key at all. The caller refuses the request, and that refusal is logged.
    return null;
  }
}

/** Checks a base64 DER ECDSA signature made with SHA-256. */
export function isSignedBy(key: KeyObject, text: string, signature: string): boolean {
  return verify('sha256', Buffer.from(text), key, Buffer.from(signature, 'base64'));
}
