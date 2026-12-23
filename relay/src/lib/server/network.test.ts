import * as fc from 'fast-check';
import { afterEach, expect, it, vi } from 'vitest';
import { networkOf, visitOf } from './network';

it.each([
  ['203.0.113.7', '203.0.113.7'],
  ['::ffff:203.0.113.7', '203.0.113.7'],
  ['::FFFF:203.0.113.7', '203.0.113.7'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
  ['2001:db8:1:2::6', '2001:db8:1:2::/64'],
  ['2001:db8::6', '2001:db8:0:0::/64'],
  ['2001:db8::1:2:3:4:5', '2001:db8:0:1::/64'],
  ['2001::1:2:3:4:5', '2001:0:0:1::/64'],
  ['::1', '0:0:0:0::/64']
])('puts %s in the network %s', (address, network) => {
  expect(networkOf(address)).toBe(network);
});

it('gives one network to every IPv6 address a visitor can pick, however it is written', async () => {
  const group = fc.integer({ min: 0, max: 0xffff });
  const four = fc.array(group, { minLength: 4, maxLength: 4 });
  const long = (groups: number[]) => groups.map(value => value.toString(16).padStart(4, '0').toUpperCase()).join(':');
  await fc.assert(fc.property(four, four, four, (network, first, second) => {
    const short = network.map(value => value.toString(16)).join(':');
    expect(networkOf(long([...network, ...first]))).toBe(`${short}::/64`);
    expect(networkOf(long([...network, ...second]))).toBe(`${short}::/64`);
  }));
});

it.each(['', 'unknown', '203.0.113.7:80', 'x::ffff:203.0.113.7', '::ffff:203.0.113.7x'])('refuses %j, which is no address', address => {
  expect(() => networkOf(address)).toThrow("The visitor's address is not an IP address");
});

afterEach(() => vi.unstubAllEnvs());

it('gives the network and the time of a request', () => {
  vi.stubEnv('ADDRESS_HEADER', 'x-forwarded-for');
  const visit = visitOf({ getClientAddress: () => '2001:db8:1:2::6' });
  expect(visit.network).toBe('2001:db8:1:2::/64');
  expect(Math.abs(Date.now() - visit.now)).toBeLessThan(60_000);
});

it.each([undefined, ''])('refuses to count when ADDRESS_HEADER is %j, as every visitor would have the address of the proxy', header => {
  vi.stubEnv('ADDRESS_HEADER', header);
  expect(() => visitOf({ getClientAddress: () => '203.0.113.7' })).toThrow('ADDRESS_HEADER must be set');
});
