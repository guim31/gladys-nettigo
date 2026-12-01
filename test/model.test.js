// -----------------------------------------------------------------------------
// Parsing of /data.json and /config, and the CAQI, on the answers recorded by
// the tests of the Home Assistant library (bieniu/nettigo-air-monitor) and on
// answers written after the NAMF firmware. The expected CAQI are the library's.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEASURES, caqiLevel, caqiOf, parseData, parseMac, subIndex } from '../src/nam/model.js';
import { fixture } from './helpers/fakeNam.js';

test('a box with every sensor: each value under its key, pressures in hPa, GPS and PM4 left out', () => {
  const { firmware, ageSeconds, values } = parseData(fixture('all-sensors-namf-2020-36.json'));
  assert.equal(firmware, 'NAMF-2020-36');
  assert.equal(ageSeconds, 144);
  assert.equal(values[MEASURES.SDS011_PM10], 22.7);
  assert.equal(values[MEASURES.SDS011_PM25], 20);
  assert.equal(values[MEASURES.PMS_PM1], 6);
  assert.equal(values[MEASURES.SPS30_PM25], 34.3);
  assert.equal(values[MEASURES.MHZ14A_CO2], 865);
  assert.equal(values[MEASURES.BME280_PRESSURE], 989.2);
  assert.equal(values[MEASURES.BMP280_PRESSURE], 1022);
  assert.equal(values[MEASURES.BMP180_PRESSURE], 996.8);
  assert.equal(values[MEASURES.BMP180_TEMPERATURE], 10.8);
  assert.equal(values[MEASURES.DHT22_TEMPERATURE], 6.3);
  assert.equal(values[MEASURES.DHT22_HUMIDITY], 46.2);
  assert.equal(values[MEASURES.DS18B20_TEMPERATURE], 12.9);
  assert.equal(values[MEASURES.BH1750_ILLUMINANCE], 65);
  assert.equal(values[MEASURES.WIFI_SIGNAL], -85);
  // The worst of the three dust sensors: SPS30 54, SDS011 34, PMS 19.
  assert.equal(values[MEASURES.CAQI], 54);
  for (const key of Object.keys(values)) {
    assert.ok(Object.values(MEASURES).includes(key), key);
  }
  assert.equal(Object.keys(values).length, Object.values(MEASURES).length, 'every measurement');
});

test('the CAQI of each dust sensor is the one of the Home Assistant library', () => {
  const pick = (values, pm25, pm10) => caqiOf({ [pm25]: values[pm25], [pm10]: values[pm10] });
  const { values } = parseData(fixture('all-sensors-namf-2020-36.json'));
  assert.equal(pick(values, MEASURES.SDS011_PM25, MEASURES.SDS011_PM10), 34);
  assert.equal(pick(values, MEASURES.PMS_PM25, MEASURES.PMS_PM10), 19);
  assert.equal(parseData(fixture('airrohr-nrz-2024-135.json')).values[MEASURES.CAQI], 2);
});

test('the CAQI bands: limits, floor to the microgram, cap at 100', () => {
  const PM25 = [
    [0, 14],
    [15, 29],
    [30, 54],
    [55, 109],
  ];
  assert.equal(subIndex(0, PM25), 0);
  assert.equal(subIndex(14.9, PM25), 24);
  assert.equal(subIndex(15, PM25), 25);
  assert.equal(subIndex(109, PM25), 99);
  assert.equal(subIndex(110, PM25), 100);
  assert.equal(subIndex(900, PM25), 100);
  assert.equal(caqiLevel(24), 'very_low');
  assert.equal(caqiLevel(25), 'low');
  assert.equal(caqiLevel(74), 'medium');
  assert.equal(caqiLevel(99), 'high');
  assert.equal(caqiLevel(100), 'very_high');
  assert.equal(caqiLevel(undefined), null);
  assert.equal(caqiOf({ [MEASURES.BME280_TEMPERATURE]: 20 }), null);
});

test('missing and odd values: null skipped, BH1750 without sensor skipped, unknown types ignored', () => {
  const { values } = parseData(fixture('invalid.json'));
  assert.equal(values[MEASURES.SDS011_PM10], undefined);
  assert.equal(values[MEASURES.SDS011_PM25], 20);
  assert.equal(values[MEASURES.CAQI], 34);
  const indoor = parseData(fixture('indoor-sps30-mhz14a.json')).values;
  assert.equal(indoor[MEASURES.BH1750_ILLUMINANCE], undefined);
  assert.equal(indoor[MEASURES.MHZ14A_CO2], 1184);
  const other = parseData({ sensordatavalues: [{ value_type: 'MHZ14A_co2', value: '700.4' }] });
  assert.deepEqual(other, { firmware: null, ageSeconds: null, values: { mhz14a_co2: 700 } });
  assert.deepEqual(parseData(fixture('after-boot.json')).values, {});
});

test('a document that is not a NAM data.json is refused', () => {
  for (const document of [null, {}, { sensordatavalues: 'x' }, [1, 2]]) {
    assert.throws(() => parseData(document), TypeError);
  }
});

test('the MAC address of the /config page, NAMF and airRohr spellings', () => {
  assert.equal(parseMac('<br/>MAC: AA:BB:CC:DD:EE:0F<br/>'), 'aabbccddee0f');
  assert.equal(parseMac('<b>ID: 1122334 (aabbccddeeff)</b>'), 'aabbccddeeff');
  assert.equal(parseMac('<html>no address here</html>'), null);
  assert.equal(parseMac('MAC: 00:00:00:00:00:00'), null);
  assert.equal(parseMac(undefined), null);
});
