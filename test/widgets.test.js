// -----------------------------------------------------------------------------
// The `air_quality` widget: tiles bound to features the device has, the CAQI
// level in colour, the CO₂ row, the budget of the core, and the messages when
// nothing is chosen or the sensor is gone.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WIDGET_COLORS, validateWidgetContent } from '@gladysassistant/integration-sdk';
import { MEASURES } from '../src/nam/model.js';
import { TEXT, buildContent, co2Color } from '../src/widgets.js';
import { create, createWorld } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function get(w, settings, language = 'fr') {
  const ack = await w.fake.widgetGet('air_quality', { settings, language });
  assert.equal(ack.success, true);
  return ack.data.content;
}

const boundIds = (content) =>
  content.components.filter((c) => c.device_feature).map((c) => c.device_feature);

test('the outdoor box: SDS011 dust, SHT3x climate, the CAQI level in green', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.10');
  const content = await get(w, { device: device.external_id });
  validateWidgetContent(content);
  assert.equal(content.components[0].text, device.name);
  assert.deepEqual(
    boundIds(content),
    [
      MEASURES.SDS011_PM25,
      MEASURES.SDS011_PM10,
      MEASURES.SHT3X_TEMPERATURE,
      MEASURES.SHT3X_HUMIDITY,
    ].map((key) => `${device.external_id}:${key}`),
  );
  const ids = new Set(device.features.map((feature) => feature.external_id));
  assert.ok(
    boundIds(content).every((id) => ids.has(id)),
    'only features the device has',
  );
  const status = content.components.find((c) => c.type === 'status');
  assert.deepEqual(status.items, [
    { label: "Qualité de l'air", value: 'Très bonne · CAQI 14', color: WIDGET_COLORS.SUCCESS },
  ]);
});

test('the indoor box: SPS30 dust, HECA climate, CO₂ in red; the climate can be hidden', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.11');
  const content = await get(w, { device: device.external_id }, 'en');
  validateWidgetContent(content);
  assert.deepEqual(
    boundIds(content).map((id) => id.split(':').pop()),
    [MEASURES.SPS30_PM25, MEASURES.SPS30_PM10, MEASURES.HECA_TEMPERATURE, MEASURES.HECA_HUMIDITY],
  );
  const status = content.components.find((c) => c.type === 'status');
  assert.deepEqual(status.items[1], {
    label: 'CO₂',
    value: '1,184 ppm',
    color: WIDGET_COLORS.DANGER,
  });

  const hidden = await get(w, { device: device.external_id, show_climate: false });
  assert.deepEqual(
    boundIds(hidden).map((id) => id.split(':').pop()),
    [MEASURES.SPS30_PM25, MEASURES.SPS30_PM10],
  );
});

test('the box with every sensor stays within the budget of the core', async (t) => {
  const w = await world(t);
  const device = await create(w, '192.0.2.12');
  w.monitors['192.0.2.12'].online = false;
  for (let i = 0; i < 3; i += 1) {
    w.clock.advance(120_000);
    await w.hub.runCycle();
  }
  await w.hub.rescan;
  const content = await get(w, { device: device.external_id });
  validateWidgetContent(content);
  assert.ok(content.components.length <= 8);
  assert.ok(content.components.filter((c) => c.type === 'text').length <= 2);
  assert.equal(content.components.at(-1).text, TEXT.unreachable.fr);
});

test('no sensor chosen, or a sensor gone: a sentence', async (t) => {
  const w = await world(t);
  assert.equal((await get(w, {})).components[0].text, TEXT.pick.fr);
  const gone = await get(w, { device: 'ext:test-integration:nam:0242ac110000' }, 'de');
  assert.equal(gone.components[0].text, TEXT.unknown.de);
});

test('no reading yet: a neutral row; CO₂ colours', () => {
  const content = buildContent(
    { name: 'NAM', deviceId: 'x', reachable: null, values: {}, keys: [] },
    'es',
  );
  validateWidgetContent(content);
  assert.deepEqual(content.components.at(-1).items[0], {
    label: 'Calidad del aire',
    value: 'Aún sin medición',
    color: WIDGET_COLORS.NEUTRAL,
  });
  assert.equal(co2Color(800), WIDGET_COLORS.SUCCESS);
  assert.equal(co2Color(1000), WIDGET_COLORS.WARNING);
  assert.equal(co2Color(1001), WIDGET_COLORS.DANGER);
});
