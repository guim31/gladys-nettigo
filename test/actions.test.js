// -----------------------------------------------------------------------------
// The configuration action "Search" and the scene action "Get the air
// quality": a real success resolves (green in Gladys), every failure throws an
// error whose message is the multi-language object (red), as the SDK acks it.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GET_AIR_QUALITY } from '../src/scenes.js';
import { FakeNam, fixture } from './helpers/fakeNam.js';
import { create, createWorld } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('search: lists the boxes found, and says how to add them', async (t) => {
  const w = await world(t, { config: { hosts: 'not_valid!' } });
  await create(w, '192.0.2.10');
  const ack = await w.fake.action('search', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /^4 capteur\(s\), 4 répondent :/);
  assert.match(ack.data.message.fr, /Nettigo Air Monitor 00a1 \(192\.0\.2\.10\)/);
  assert.match(ack.data.message.fr, /onglet Découverte/);
  assert.match(ack.data.message.en, /Ignored addresses: not_valid!/);
});

test('search: nothing found is a failure, with the reason', async (t) => {
  const auth = { username: 'admin', password: 'x' };
  const monitors = {
    '192.0.2.11': new FakeNam({
      data: fixture('indoor-sps30-mhz14a.json'),
      mac: '0242ac1100b2',
      auth,
    }),
  };
  const w = await world(t, { monitors, announced: null, config: { hosts: '192.0.2.11' } });
  const ack = await w.fake.action('search', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /^Aucun Nettigo Air Monitor trouvé\./);
  assert.match(ack.error.fr, /192\.0\.2\.11 : demande un nom d'utilisateur/);
  assert.match(ack.error.fr, /mDNS/);
  assert.match(ack.error.de, /Kein Nettigo Air Monitor gefunden/);
});

test('get_air_quality: the level, the dust and a sentence for a notification', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.12');
  const ack = await w.fake.sceneAction(GET_AIR_QUALITY, { device: device.external_id });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    caqi: 54,
    level: 'medium',
    level_label: 'Moyenne',
    pm25: 34.3,
    pm10: 21.2,
    summary: "Qualité de l'air moyenne (CAQI 54) · PM2,5 34,3 µg/m³ · PM10 21,2 µg/m³",
  });
});

test('get_air_quality fails on an unknown box, a silent box, a box without dust sensor', async (t) => {
  const monitors = {
    '192.0.2.10': new FakeNam({
      data: fixture('home-sds011-bme280-sht3x.json'),
      mac: '0242ac1100a1',
    }),
    '192.0.2.14': new FakeNam({
      data: {
        software_version: 'NAMF-2020-46',
        sensordatavalues: [{ value_type: 'signal', value: '-60' }],
      },
      mac: '0242ac1100f7',
    }),
  };
  const w = await world(t, { monitors });
  const unknown = await w.fake.sceneAction(GET_AIR_QUALITY, {
    device: 'ext:test-integration:nam:0242ac110000',
  });
  assert.equal(unknown.success, false);
  assert.match(unknown.error.fr, /Nettigo Air Monitor inconnu/);

  const noDust = await create(w, '192.0.2.14');
  const ack = await w.fake.sceneAction(GET_AIR_QUALITY, { device: noDust.external_id });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /n'a pas encore de mesure de particules/);

  const device = await create(w, '192.0.2.10');
  monitors['192.0.2.10'].online = false;
  for (let i = 0; i < 3; i += 1) {
    w.clock.advance(120_000);
    await w.hub.runCycle();
  }
  await w.hub.rescan;
  const silent = await w.fake.sceneAction(GET_AIR_QUALITY, { device: device.external_id });
  assert.equal(silent.success, false);
  assert.equal(silent.error.fr, 'Nettigo Air Monitor 00a1 ne répond pas.');
  assert.equal(silent.error.es, 'Nettigo Air Monitor 00a1 no responde.');
});
