// -----------------------------------------------------------------------------
// The hub against fake NAM boxes on an in-memory network and the SDK's fake
// Gladys: discovery, identity, states, reachability, credentials, persistence
// and the scene triggers.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEASURES } from '../src/nam/model.js';
import { LEVEL_TRIGGER, UNREACHABLE_TRIGGER } from '../src/hub.js';
import { CONNECTION_TEXT } from '../src/messages.js';
import { FakeNam, fixture } from './helpers/fakeNam.js';
import { create, createWorld, cycle, discovered, featureId } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const keysOf = (device) => device.features.map((feature) => feature.external_id.split(':').pop());

test('the boxes announced over mDNS are in the Discovery list, with the sensors they have', async (t) => {
  const w = await world(t);
  assert.equal(w.fake.discoveredDevices.length, 4);
  const outside = discovered(w, '192.0.2.10');
  assert.equal(outside.name, 'Nettigo Air Monitor 00a1');
  assert.equal(outside.external_id, 'ext:test-integration:nam:0242ac1100a1');
  assert.equal(outside.should_poll, false);
  assert.equal(outside.poll_frequency, undefined);
  assert.deepEqual(keysOf(outside), [
    MEASURES.CAQI,
    MEASURES.SDS011_PM25,
    MEASURES.SDS011_PM10,
    MEASURES.SHT3X_TEMPERATURE,
    MEASURES.SHT3X_HUMIDITY,
    MEASURES.BME280_TEMPERATURE,
    MEASURES.BME280_HUMIDITY,
    MEASURES.BME280_PRESSURE,
    MEASURES.WIFI_SIGNAL,
  ]);
  assert.deepEqual(outside.features.map((feature) => feature.name).slice(0, 4), [
    "Indice de qualité de l'air (CAQI)",
    'PM2,5 (SDS011)',
    'PM10 (SDS011)',
    'Température (SHT3x)',
  ]);
  assert.deepEqual(outside.params, [
    { name: 'HOST', value: '192.0.2.10' },
    { name: 'MAC', value: '02:42:AC:11:00:A1' },
    { name: 'FIRMWARE', value: 'NAMF-2020-46' },
  ]);
  assert.equal(w.fake.connectionStatus.connected, true);
  // Nothing is published for a device the user has not added.
  assert.equal(w.fake.states.length, 0);
});

test('without mDNS, the typed addresses are read; a URL pasted is accepted', async (t) => {
  const w = await world(t, {
    announced: null,
    config: { hosts: 'http://192.0.2.11/values, 300.1.1.1' },
  });
  assert.deepEqual(
    w.fake.discoveredDevices.map((device) => device.external_id.split(':').pop()),
    ['0242ac1100b2'],
  );
  assert.deepEqual(w.hub.config.invalidHosts, ['300.1.1.1']);
});

test('nothing found: the configuration screen says so', async (t) => {
  const w = await world(t, { monitors: {} });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.deepEqual(w.fake.connectionStatus.message, CONNECTION_TEXT.noSensor);
});

test('a protected box: found only with the credentials, the screen asks for them', async (t) => {
  const auth = { username: 'admin', password: 's3cret' };
  const monitors = {
    '192.0.2.11': new FakeNam({
      data: fixture('indoor-sps30-mhz14a.json'),
      mac: '0242ac1100b2',
      auth,
    }),
  };
  const w = await world(t, { monitors });
  assert.equal(w.fake.discoveredDevices.length, 0);
  assert.deepEqual(w.fake.connectionStatus.message, CONNECTION_TEXT.credentials);

  await w.fake.configUpdated({ ...w.fake.config, username: 'admin', password: 's3cret' });
  assert.equal(w.fake.discoveredDevices.length, 1);
  assert.equal(w.fake.connectionStatus.connected, true);
  const device = await create(w, '192.0.2.11');
  assert.equal(w.fake.lastState(featureId(device, MEASURES.MHZ14A_CO2)), 1184);
});

test('a created device gets every state at once, then only what changed', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.10');
  assert.equal(w.fake.lastState(featureId(device, MEASURES.SDS011_PM25)), 8.3);
  assert.equal(w.fake.lastState(featureId(device, MEASURES.CAQI)), 14);
  assert.equal(w.fake.lastState(featureId(device, MEASURES.BME280_PRESSURE)), 1013.2);
  assert.equal(w.fake.states.length, keysOf(device).length);
  assert.equal(w.fake.widgetRefreshes.at(-1), 'air_quality');

  w.monitors['192.0.2.10'].set('SDS_P2', '9.04');
  const before = w.fake.states.length;
  await cycle(w);
  assert.equal(w.fake.lastState(featureId(device, MEASURES.SDS011_PM25)), 9);
  // PM2.5 and the CAQI changed (14 → 15); the rest is the same.
  assert.equal(w.fake.states.length - before, 2);
});

test('a box unplugged: unreachable after three readings, the trigger fires once', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.10');
  w.monitors['192.0.2.10'].online = false;
  await cycle(w);
  await cycle(w);
  assert.equal(w.fake.sceneEvents.length, 0);
  await cycle(w);
  await cycle(w);
  await w.hub.rescan;
  assert.deepEqual(w.fake.sceneEvents, [
    {
      key: UNREACHABLE_TRIGGER,
      data: { device: device.external_id, name: device.name, address: '192.0.2.10' },
    },
  ]);
  assert.deepEqual(w.fake.transports.at(-1), {
    device_external_id: device.external_id,
    transport: 'unreachable',
  });

  w.monitors['192.0.2.10'].online = true;
  await cycle(w);
  assert.deepEqual(w.fake.transports.at(-1), {
    device_external_id: device.external_id,
    transport: 'local',
  });
});

test('the air quality trigger fires on a new level confirmed by two readings', async (t) => {
  const w = await world(t, { config: { language: 'en' } });
  const device = await create(w, '192.0.2.10');
  const nam = w.monitors['192.0.2.10'];
  nam.set('SDS_P2', '40.00'); // CAQI 60: medium
  await cycle(w);
  assert.equal(w.fake.sceneEvents.length, 0, 'one reading is not enough');
  nam.set('SDS_P2', '41.00');
  await cycle(w);
  assert.deepEqual(w.fake.sceneEvents, [
    {
      key: LEVEL_TRIGGER,
      data: {
        device: device.external_id,
        level: 'medium',
        name: device.name,
        level_label: 'Medium',
        caqi: 61,
        previous_level: 'very_low',
      },
    },
  ]);
  // Back and forth on one reading: nothing.
  nam.set('SDS_P2', '5.00');
  await cycle(w);
  nam.set('SDS_P2', '41.00');
  await cycle(w);
  assert.equal(w.fake.sceneEvents.length, 1);
});

test('a box that moved to another address (DHCP) is found again by mDNS', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.10');
  const nam = w.monitors['192.0.2.10'];
  w.network.hosts['192.0.2.50'] = nam;
  delete w.network.hosts['192.0.2.10'];
  w.fake.scanResults = {
    mdns: [
      {
        name: 'NAM-1100a1',
        host: 'NAM-1100a1.local',
        addresses: ['192.0.2.50'],
        port: 80,
        txt: [],
      },
    ],
  };
  nam.set('SDS_P2', '3.00');
  for (let i = 0; i < 3; i += 1) {
    await cycle(w, 400_000);
  }
  await w.hub.rescan;
  await cycle(w);
  assert.equal(w.fake.lastState(featureId(device, MEASURES.SDS011_PM25)), 3);
  const moved = w.fake.discoveredDevices.find((d) => d.external_id === device.external_id);
  assert.equal(moved.params[0].value, '192.0.2.50');
});

test('another box answering at the address is not taken for the first one', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.10');
  // The indoor box (other sensors, other MAC) takes the outdoor box's address.
  w.network.hosts['192.0.2.10'] = new FakeNam({
    data: fixture('indoor-sps30-mhz14a.json'),
    mac: '0242ac110099',
  });
  const before = w.fake.states.length;
  await cycle(w);
  assert.equal(w.fake.states.length, before, 'nothing published');
  assert.equal(w.hub.boxes.get('0242ac1100a1').failures, 1);
  assert.equal(w.fake.lastState(featureId(device, MEASURES.SDS011_PM25)), 8.3);
});

test('a box read right after a boot keeps its features, and offers new ones later', async (t) => {
  const nam = new FakeNam({ data: fixture('after-boot.json'), mac: '0242ac1100e5' });
  const w = await world(t, { monitors: { '192.0.2.20': nam } });
  assert.equal(w.fake.discoveredDevices.length, 0, 'nothing measured yet');
  nam.data = fixture('home-sds011-bme280-sht3x.json');
  // The next reading cycle, not a new search, brings it to the Discover tab.
  await cycle(w);
  const device = await create(w, '192.0.2.20');
  nam.data = fixture('after-boot.json');
  await cycle(w);
  assert.deepEqual(keysOf(w.fake.discoveredDevices[0]), keysOf(device));
  // A CO₂ sensor soldered on later: the MAC is checked, then a new feature.
  nam.data = fixture('home-sds011-bme280-sht3x.json');
  nam.set('conc_co2_ppm', '612');
  const configReads = () => nam.requests.filter((request) => request.path === '/config').length;
  const before = configReads();
  await cycle(w);
  assert.equal(configReads(), before + 1, 'the MAC is checked');
  assert.ok(keysOf(w.fake.discoveredDevices[0]).includes(MEASURES.MHZ14A_CO2));
});

test('a restart knows the boxes from /data, even when they are off', async (t) => {
  const first = await createWorld();
  await first.app.stop();
  const monitors = {};
  const w = await world(t, { monitors, dataDir: first.dataDir });
  assert.equal(w.fake.discoveredDevices.length, 4);
});

test('a restart with every box off: not answering at once, the search fails in red', async (t) => {
  const first = await createWorld();
  await first.app.stop();
  const w = await world(t, { monitors: {}, dataDir: first.dataDir });
  assert.deepEqual(w.fake.connectionStatus.message, CONNECTION_TEXT.noAnswer);
  const ack = await w.fake.action('search', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /^Aucun Nettigo Air Monitor trouvé/);
});

test('a device whose /data entry is lost is rebuilt from its parameters', async (t) => {
  const first = await createWorld();
  const device = await create(first, '192.0.2.11');
  await first.app.stop();
  const w = await world(t, { announced: null, devices: [device] });
  assert.equal(w.hub.boxes.get('0242ac1100b2').host, '192.0.2.11');
  assert.equal(w.fake.lastState(featureId(device, MEASURES.MHZ14A_CO2)), 1184);
});

test('the core poll is a fallback: skipped while the timer has just read', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.10');
  const reads = () =>
    w.monitors['192.0.2.10'].requests.filter((r) => r.path === '/data.json').length;
  const before = reads();
  assert.deepEqual(await w.fake.poll(device), { success: true });
  assert.equal(reads(), before);
  w.clock.advance(120_000);
  await w.fake.poll(device);
  assert.equal(reads(), before + 1);
});

test('a reconnection publishes everything again', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.10');
  const before = w.fake.states.length;
  await w.gladys.disconnect();
  await w.gladys.connect();
  assert.equal(w.fake.states.length - before, keysOf(device).length);
});
