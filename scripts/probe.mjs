#!/usr/bin/env node
// -----------------------------------------------------------------------------
// Read-only probe of a real Nettigo Air Monitor, through the integration's own
// HTTP client and parser:
//
//   node scripts/probe.mjs <ip[:port]>          what the integration would read
//   node scripts/probe.mjs <ip[:port]> --raw    the raw /data.json, anonymized
//                                               (GPS position removed), to turn
//                                               into a test fixture
//
// Credentials, if the web interface is protected: NAM_USERNAME and
// NAM_PASSWORD in the environment (never printed). Only GET requests.
// -----------------------------------------------------------------------------

import { NamClient } from '../src/nam/client.js';

const [host, flag] = process.argv.slice(2);
if (!host || host.startsWith('-')) {
  console.error('Usage: node scripts/probe.mjs <ip[:port]> [--raw]');
  process.exit(2);
}

const client = new NamClient(host, {
  username: process.env.NAM_USERNAME ?? '',
  password: process.env.NAM_PASSWORD ?? '',
});

try {
  if (flag === '--raw') {
    const document = JSON.parse(await client.get('/data.json'));
    document.sensordatavalues = (document.sensordatavalues ?? []).filter(
      (item) => !/^GPS_/i.test(item?.value_type ?? ''),
    );
    console.log(JSON.stringify(document, null, 2));
  } else {
    const data = await client.getData();
    console.log(`Firmware: ${data.firmware ?? '(none)'}, measured ${data.ageSeconds ?? '?'} s ago`);
    console.table(data.values);
    try {
      const mac = await client.getMac();
      console.log(`MAC: …${mac.slice(-4)}`);
    } catch (err) {
      console.log(`MAC: unavailable (${err.message})`);
    }
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
