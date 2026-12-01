// -----------------------------------------------------------------------------
// The HTTP client against a fake NAM served over real HTTP on the loopback:
// readings, MAC address, Basic authentication, and the failures a user meets
// (wrong password, an address that is not a NAM, a box switched off).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { NamClient, NamError, basicAuth } from '../src/nam/client.js';
import { MEASURES } from '../src/nam/model.js';
import { FakeNam, fixture, startFakeServer } from './helpers/fakeNam.js';

async function serve(t, nam) {
  const server = await startFakeServer(nam);
  t.after(() => server.close());
  return server.host;
}

test('reads the readings and the MAC address of a NAMF box', async (t) => {
  const nam = new FakeNam({ data: fixture('home-sds011-bme280-sht3x.json'), mac: '0242ac1100a1' });
  const client = new NamClient(await serve(t, nam));
  const data = await client.getData();
  assert.equal(data.firmware, 'NAMF-2020-46');
  assert.equal(data.values[MEASURES.SDS011_PM25], 8.3);
  assert.equal(data.values[MEASURES.BME280_PRESSURE], 1013.2);
  assert.equal(await client.getMac(), '0242ac1100a1');
  assert.ok(nam.requests.every((request) => request.authorization === null));
});

test('reads the MAC address of an airRohr box', async (t) => {
  const nam = new FakeNam({
    data: fixture('airrohr-nrz-2024-135.json'),
    mac: '0242ac1100d4',
    flavor: 'airrohr',
  });
  assert.equal(await new NamClient(await serve(t, nam)).getMac(), '0242ac1100d4');
});

test('a protected box: 401 without credentials, everything with the right ones', async (t) => {
  const auth = { username: 'admin', password: 'pa:ss wörd' };
  const nam = new FakeNam({ data: fixture('indoor-sps30-mhz14a.json'), mac: '0242ac1100b2', auth });
  const host = await serve(t, nam);
  const anonymous = new NamClient(host);
  await anonymous.getData(); // data.json stays open
  await assert.rejects(anonymous.getMac(), (err) => err instanceof NamError && err.auth);
  const wrong = new NamClient(host, { username: 'admin', password: 'nope' });
  await assert.rejects(wrong.getMac(), (err) => {
    assert.equal(err.auth, true);
    assert.doesNotMatch(err.message, /nope|admin/);
    return true;
  });
  const right = new NamClient(host, auth);
  assert.equal(await right.getMac(), '0242ac1100b2');
  assert.equal(nam.requests.at(-1).authorization, basicAuth(auth.username, auth.password));
});

test('a box that protects data.json too is read with the credentials', async (t) => {
  const auth = { username: 'admin', password: 'secret' };
  const nam = new FakeNam({
    data: fixture('indoor-sps30-mhz14a.json'),
    mac: '0242ac1100b2',
    auth,
    protectData: true,
  });
  const host = await serve(t, nam);
  await assert.rejects(new NamClient(host).getData(), (err) => err.auth);
  assert.equal((await new NamClient(host, auth).getData()).values[MEASURES.MHZ14A_CO2], 1184);
});

test('an address that is not a NAM, and a box switched off', async (t) => {
  const server = createServer((request, reply) => {
    reply.writeHead(request.url === '/data.json' ? 200 : 404, { 'Content-Type': 'text/html' });
    reply.end('<html>a router</html>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const client = new NamClient(`127.0.0.1:${server.address().port}`);
  await assert.rejects(client.getData(), (err) => err.notNam && !err.unreachable);
  await assert.rejects(client.getMac(), (err) => err.notNam && err.status === 404);

  const off = new NamClient('127.0.0.1:1', { timeoutMs: 2000 });
  await assert.rejects(off.getData(), (err) => err.unreachable);
});

test('no user name, no Authorization header', () => {
  assert.equal(basicAuth('', 'x'), null);
  assert.equal(basicAuth(undefined, undefined), null);
  assert.equal(basicAuth('a', 'b'), 'Basic YTpi');
});
