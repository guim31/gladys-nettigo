// -----------------------------------------------------------------------------
// What the integration writes to `docker logs`: at info, only the lifecycle (a
// box lost or back, one line per user action), never one line per reading
// cycle; a failure that repeats at every cycle is logged once, plus one line
// when it is over; never the credentials, even at debug.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basicAuth } from '../src/nam/client.js';
import { FakeNam, fixture } from './helpers/fakeNam.js';
import { captureLogs, create, createWorld, cycle } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const cycles = async (w, count) => {
  for (let i = 0; i < count; i += 1) {
    await cycle(w);
  }
};

const strip = (line) => line.text.replace(/^\[[^\]]+\] /, '');

test('a normal reading cycle writes nothing at info', async (t) => {
  const w = await world(t);
  await create(w, '192.0.2.10');
  await create(w, '192.0.2.11');
  const lines = captureLogs(t, 'info');
  w.monitors['192.0.2.10'].set('SDS_P2', '30.00');
  await cycles(w, 5);
  assert.deepEqual(lines, []);
});

test('LOG_LEVEL=debug shows the reading cycles', async (t) => {
  const w = await world(t);
  await create(w, '192.0.2.10');
  const lines = captureLogs(t, 'debug');
  await cycles(w, 2);
  assert.equal(lines.filter((line) => /Reading cycle: 1 sensor/.test(line.text)).length, 2);
});

test('a box lost and back is one info line each', async (t) => {
  const w = await world(t);
  await create(w, '192.0.2.10');
  const lines = captureLogs(t, 'info');
  w.monitors['192.0.2.10'].online = false;
  await cycles(w, 6);
  await w.hub.rescan;
  w.monitors['192.0.2.10'].online = true;
  await cycles(w, 3);
  assert.deepEqual(lines.map(strip), [
    '[INFO] [nettigo] Nettigo Air Monitor 00a1 does not answer (192.0.2.10)',
    '[INFO] [nettigo] Nettigo Air Monitor 00a1 answers again',
  ]);
});

test('states refused at every cycle: one warning, then one line at recovery', async (t) => {
  const w = await world(t);
  await create(w, '192.0.2.10');
  const lines = captureLogs(t, 'info');
  const publish = t.mock.method(w.gladys, 'publishChangedStates', async () => {
    throw new Error('Gladys unreachable');
  });
  for (let i = 0; i < 4; i += 1) {
    w.monitors['192.0.2.10'].set('SDS_P2', `${10 + i}.00`);
    await cycle(w);
  }
  assert.ok(publish.mock.callCount() >= 4);
  assert.deepEqual(
    lines.map((line) => [line.level, strip(line).replace(/^\[\w+\] /, '')]),
    [['warn', '[nettigo] Publishing the states failed: Gladys unreachable']],
  );
  publish.mock.restore();
  await cycles(w, 2);
  assert.equal(lines.length, 2);
  assert.match(lines[1].text, /\[INFO\].*Publishing the states works again/);
});

test('an unavailable mDNS scan is logged once', async (t) => {
  const lines = captureLogs(t, 'info');
  const w = await world(t, { announced: null, config: { hosts: '192.0.2.10' } });
  await w.fake.scanRequest();
  await w.fake.scanRequest();
  const warnings = lines.filter((line) => /mDNS scan through Gladys unavailable/.test(line.text));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].level, 'warn');
});

test('the credentials never reach the logs, even at debug', async (t) => {
  const auth = { username: 'admin', password: 's3cr3t-Pa55' };
  const monitors = {
    '192.0.2.11': new FakeNam({
      data: fixture('indoor-sps30-mhz14a.json'),
      mac: '0242ac1100b2',
      auth,
      protectData: true,
    }),
  };
  const lines = captureLogs(t, 'debug');
  const w = await world(t, { monitors, config: { username: 'admin', password: 'wrong-Pa55' } });
  await w.fake.action('search', {});
  await w.fake.configUpdated({ ...w.fake.config, password: auth.password });
  const device = await create(w, '192.0.2.11');
  await cycles(w, 2);
  await w.fake.sceneAction('get_air_quality', { device: device.external_id });
  await w.fake.configUpdated({ ...w.fake.config, password: 'wrong-Pa55' });
  await cycles(w, 4);
  assert.ok(lines.length > 10, 'the debug lines were captured');
  const token = basicAuth(auth.username, auth.password).slice(6);
  const leaked = lines.filter((line) => /Pa55/.test(line.text) || line.text.includes(token));
  assert.deepEqual(leaked, []);
  assert.ok(lines.some((line) => /asks for a user name and a password/.test(line.text)));
});
