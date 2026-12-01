// -----------------------------------------------------------------------------
// The mDNS results relayed by the core: `_http._tcp` is announced by many
// devices, only the NAM ones are kept (instance name `NAM-…`, or TXT
// `manufacturer=nettigo`, the two marks Home Assistant matches).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNamAnnouncement, mdnsHosts } from '../src/discovery.js';

const result = (name, addresses, extra = {}) => ({
  name,
  host: `${name}.local`,
  addresses,
  port: 80,
  txt: [],
  ...extra,
});

test('keeps the NAM announcements, IPv4 only, one host each', () => {
  const hosts = mdnsHosts([
    result('NAM-1100a1', ['192.0.2.10', 'fe80::1']),
    result('nam-1100b2', ['fe80::2', '192.0.2.11'], { port: 8080 }),
    result('Box-printer', ['192.0.2.30']),
    result('esp-sensor', ['192.0.2.31'], { txt: ['manufacturer=Nettigo'] }),
    result('NAM-1100a1', ['192.0.2.10']),
    result('NAM-ipv6only', ['fe80::3']),
    null,
    'garbage',
  ]);
  assert.deepEqual(hosts, ['192.0.2.10', '192.0.2.11:8080', '192.0.2.31']);
  assert.deepEqual(mdnsHosts(undefined), []);
});

test('an airRohr or another web device is not a NAM announcement', () => {
  assert.equal(isNamAnnouncement(result('airRohr-7654321', ['192.0.2.40'])), false);
  assert.equal(isNamAnnouncement(result('namespace-server', ['192.0.2.41'])), false);
  assert.equal(isNamAnnouncement(result('NAM-0001', [])), true);
});
