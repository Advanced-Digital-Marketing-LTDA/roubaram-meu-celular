import { isIP } from 'node:net';
import { addressHeader } from './settings.js';

/** When a request came, and from which network. Limits on guessing count by both. */
export interface Visit {
  network: string;
  now: number;
}

/**
 * The network a visitor's address belongs to: an IPv4 address itself, or the first 64 bits of an IPv6 one, because a single
 * IPv6 visitor can use every address that starts with them.
 */
export function networkOf(address: string): string {
  const v4 = address.replace(/^::ffff:(?=\d+\.)/i, '');
  if (isIP(v4) === 4) return v4;
  if (isIP(address) !== 6) throw new Error("The visitor's address is not an IP address");
  // Written by URL in its short form, where `::` stands for the longest run of zeros.
  const [start, end = ''] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::');
  const [before, after] = [start, end].map(part => part.split(':').filter(Boolean));
  const zeros = new Array(8 - before.length - after.length).fill('0');
  return `${[...before, ...zeros, ...after].slice(0, 4).join(':')}::/64`;
}

/** Reads when and from where a request came. Fails if the relay cannot tell visitors apart, because then they would share the limits. */
export function visitOf(event: { getClientAddress(): string }): Visit {
  addressHeader();
  return { network: networkOf(event.getClientAddress()), now: Date.now() };
}

/** A visitor who has to wait, with the limit they reached. */
export interface TooMany {
  tooMany: string;
}

/** Names the first limit that is used up, for the log, or gives null if there is none. */
export function limitReached(limits: { made: number; allowed: number; where: string }[]): TooMany | null {
  const reached = limits.find(({ made, allowed }) => made >= allowed);
  return reached === undefined ? null : { tooMany: reached.where };
}
