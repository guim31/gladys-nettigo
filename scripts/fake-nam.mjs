#!/usr/bin/env node
// -----------------------------------------------------------------------------
// Serve a fake Nettigo Air Monitor over HTTP, from a fixture of
// test/fixtures/nam: for trying the integration by hand or in a Docker test.
//
//   node scripts/fake-nam.mjs [fixture] [--port 8080] [--address 0.0.0.0]
//        [--mac 0242ac1100a1] [--user admin --password secret] [--protect-data]
//        [--airrohr]
// -----------------------------------------------------------------------------

import { parseArgs } from 'node:util';
import { FakeNam, fixture, startFakeServer } from '../test/helpers/fakeNam.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: '8080' },
    address: { type: 'string', default: '127.0.0.1' },
    mac: { type: 'string', default: '0242ac1100a1' },
    user: { type: 'string' },
    password: { type: 'string', default: '' },
    'protect-data': { type: 'boolean', default: false },
    airrohr: { type: 'boolean', default: false },
  },
});

const nam = new FakeNam({
  data: fixture(positionals[0] ?? 'home-sds011-bme280-sht3x.json'),
  mac: values.mac,
  flavor: values.airrohr ? 'airrohr' : 'namf',
  auth: values.user ? { username: values.user, password: values.password } : null,
  protectData: values['protect-data'],
});
const { host } = await startFakeServer(nam, {
  port: Number(values.port),
  address: values.address,
});
console.log(`Fake Nettigo Air Monitor on http://${host} (MAC ${values.mac})`);
