// -----------------------------------------------------------------------------
// What a Nettigo Air Monitor says about itself, in plain data.
//
// `/data.json` (NAMF firmware, and the airRohr firmware it forked from):
//
//   { "software_version": "NAMF-2020-36", "age": "144", "uptime": "45632",
//     "sensordatavalues": [ { "value_type": "SDS_P1", "value": "22.70" }, ... ] }
//
// Every value is a string. The `value_type`s name the sensor and the
// measurement; the integration knows the ones of the NAMF firmware, in the
// spelling the `nettigo-air-monitor` library of Home Assistant reads
// (bieniu/nettigo-air-monitor, Apache-2.0):
//   - dust: SDS_P1/SDS_P2 (SDS011), PMS_P0/P1/P2 (Plantower), SPS30_P0/P1/P2/P4
//     (Sensirion SPS30); P0 is PM1, P1 is PM10, P2 is PM2.5, P4 is PM4;
//   - climate: BME280_*, BMP280_*, BMP_* (BMP180), SHT3X_*, HECA_*,
//     temperature/humidity (DHT22), DS18B20_temperature; pressures in pascals;
//   - CO₂: conc_co2_ppm (MH-Z14A; `MHZ14A_co2` on some builds);
//   - ambient_light (BH1750, -1 without the sensor), signal (Wi-Fi, dBm).
// The rest (samples, min_micro, max_micro, interval, GPS_*) is ignored, and so
// is PM4: Gladys has no PM4 category.
//
// The device identity is the MAC address, printed on the `/config` page:
// "MAC: AA:BB:CC:DD:EE:FF" on the NAMF firmware, "ID: 1234567 (aabbccddeeff)"
// on the airRohr one — the pattern of the library.
// -----------------------------------------------------------------------------

/** Measurement keys: the feature keys, frozen once published. */
export const MEASURES = {
  CAQI: 'caqi',
  SPS30_PM1: 'sps30_pm1',
  SPS30_PM25: 'sps30_pm25',
  SPS30_PM10: 'sps30_pm10',
  PMS_PM1: 'pms_pm1',
  PMS_PM25: 'pms_pm25',
  PMS_PM10: 'pms_pm10',
  SDS011_PM25: 'sds011_pm25',
  SDS011_PM10: 'sds011_pm10',
  MHZ14A_CO2: 'mhz14a_co2',
  SHT3X_TEMPERATURE: 'sht3x_temperature',
  SHT3X_HUMIDITY: 'sht3x_humidity',
  BME280_TEMPERATURE: 'bme280_temperature',
  BME280_HUMIDITY: 'bme280_humidity',
  BME280_PRESSURE: 'bme280_pressure',
  HECA_TEMPERATURE: 'heca_temperature',
  HECA_HUMIDITY: 'heca_humidity',
  DHT22_TEMPERATURE: 'dht22_temperature',
  DHT22_HUMIDITY: 'dht22_humidity',
  BMP280_TEMPERATURE: 'bmp280_temperature',
  BMP280_PRESSURE: 'bmp280_pressure',
  BMP180_TEMPERATURE: 'bmp180_temperature',
  BMP180_PRESSURE: 'bmp180_pressure',
  DS18B20_TEMPERATURE: 'ds18b20_temperature',
  BH1750_ILLUMINANCE: 'bh1750_illuminance',
  WIFI_SIGNAL: 'wifi_signal',
};

/** Publication order of the features. */
export const MEASURE_ORDER = Object.values(MEASURES);

// value_type (lower case) → [measurement key, decimals kept, divisor].
const VALUE_TYPES = {
  sps30_p0: [MEASURES.SPS30_PM1, 1],
  sps30_p2: [MEASURES.SPS30_PM25, 1],
  sps30_p1: [MEASURES.SPS30_PM10, 1],
  pms_p0: [MEASURES.PMS_PM1, 1],
  pms_p2: [MEASURES.PMS_PM25, 1],
  pms_p1: [MEASURES.PMS_PM10, 1],
  sds_p2: [MEASURES.SDS011_PM25, 1],
  sds_p1: [MEASURES.SDS011_PM10, 1],
  conc_co2_ppm: [MEASURES.MHZ14A_CO2, 0],
  mhz14a_co2: [MEASURES.MHZ14A_CO2, 0],
  sht3x_temperature: [MEASURES.SHT3X_TEMPERATURE, 1],
  sht3x_humidity: [MEASURES.SHT3X_HUMIDITY, 1],
  bme280_temperature: [MEASURES.BME280_TEMPERATURE, 1],
  bme280_humidity: [MEASURES.BME280_HUMIDITY, 1],
  bme280_pressure: [MEASURES.BME280_PRESSURE, 1, 100],
  heca_temperature: [MEASURES.HECA_TEMPERATURE, 1],
  heca_humidity: [MEASURES.HECA_HUMIDITY, 1],
  temperature: [MEASURES.DHT22_TEMPERATURE, 1],
  humidity: [MEASURES.DHT22_HUMIDITY, 1],
  bmp280_temperature: [MEASURES.BMP280_TEMPERATURE, 1],
  bmp280_pressure: [MEASURES.BMP280_PRESSURE, 1, 100],
  bmp_temperature: [MEASURES.BMP180_TEMPERATURE, 1],
  bmp_pressure: [MEASURES.BMP180_PRESSURE, 1, 100],
  ds18b20_temperature: [MEASURES.DS18B20_TEMPERATURE, 1],
  ambient_light: [MEASURES.BH1750_ILLUMINANCE, 0],
  signal: [MEASURES.WIFI_SIGNAL, 0],
};

// The dust sensors, best first: the source of the CAQI and of the widget.
export const PM_SENSORS = [
  { pm25: MEASURES.SPS30_PM25, pm10: MEASURES.SPS30_PM10 },
  { pm25: MEASURES.PMS_PM25, pm10: MEASURES.PMS_PM10 },
  { pm25: MEASURES.SDS011_PM25, pm10: MEASURES.SDS011_PM10 },
];
export const TEMPERATURE_ORDER = [
  MEASURES.SHT3X_TEMPERATURE,
  MEASURES.BME280_TEMPERATURE,
  MEASURES.HECA_TEMPERATURE,
  MEASURES.DHT22_TEMPERATURE,
  MEASURES.BMP280_TEMPERATURE,
  MEASURES.DS18B20_TEMPERATURE,
  MEASURES.BMP180_TEMPERATURE,
];
export const HUMIDITY_ORDER = [
  MEASURES.SHT3X_HUMIDITY,
  MEASURES.BME280_HUMIDITY,
  MEASURES.HECA_HUMIDITY,
  MEASURES.DHT22_HUMIDITY,
];

const round = (value, decimals) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/**
 * Parse a `/data.json` document. Throws on a document that is not one (no
 * `sensordatavalues` list): the address is not a NAM.
 * @returns {{ firmware: string|null, ageSeconds: number|null, values: Record<string, number> }}
 */
export function parseData(document) {
  if (!document || typeof document !== 'object' || !Array.isArray(document.sensordatavalues)) {
    throw new TypeError('not a Nettigo Air Monitor data.json');
  }
  const values = {};
  for (const item of document.sensordatavalues) {
    const type = typeof item?.value_type === 'string' ? item.value_type.toLowerCase() : '';
    const spec = VALUE_TYPES[type];
    if (!spec) {
      continue;
    }
    const raw = Number.parseFloat(item.value);
    if (!Number.isFinite(raw)) {
      continue;
    }
    const [key, decimals, divisor = 1] = spec;
    // The firmware writes -1 for a BH1750 it cannot read.
    if (key === MEASURES.BH1750_ILLUMINANCE && raw < 0) {
      continue;
    }
    values[key] = round(raw / divisor, decimals);
  }
  const caqi = caqiOf(values);
  if (caqi !== null) {
    values[MEASURES.CAQI] = caqi;
  }
  const firmware =
    typeof document.software_version === 'string' && document.software_version.trim()
      ? document.software_version.trim().slice(0, 40)
      : null;
  const age = Number.parseInt(document.age, 10);
  return { firmware, ageSeconds: Number.isFinite(age) && age >= 0 ? age : null, values };
}

const MAC_PATTERN = /(?:[0-9a-f]{2}:){5}[0-9a-f]{2}|\([0-9a-f]{12}\)/i;

/** The MAC address printed on the `/config` page, as 12 lower-case hex digits, or null. */
export function parseMac(html) {
  const match = MAC_PATTERN.exec(String(html ?? ''));
  if (!match) {
    return null;
  }
  const mac = match[0].replace(/[():]/g, '').toLowerCase();
  // A blank or broadcast address identifies nothing.
  return /^(0{12}|f{12})$/.test(mac) ? null : mac;
}

// --- Common Air Quality Index (CAQI) -------------------------------------------
//
// The European CAQI of CITEAIR, hourly grid, like the `aqipy` library that the
// Home Assistant integration uses: each pollutant gives a sub-index by linear
// interpolation within its band, the index is the highest sub-index, capped at
// 100. The concentrations are floored to the microgram first, as aqipy does.
// The NAM averages its dust readings over its measuring interval (2.5 minutes
// by default), not an hour: the index is a reading aid, not the official one.

const INDEX_BANDS = [
  [0, 24],
  [25, 49],
  [50, 74],
  [75, 99],
];
const PM10_BANDS = [
  [0, 24],
  [25, 49],
  [50, 89],
  [90, 179],
];
const PM25_BANDS = [
  [0, 14],
  [15, 29],
  [30, 54],
  [55, 109],
];

export const CAQI_LEVELS = ['very_low', 'low', 'medium', 'high', 'very_high'];

/** The CAQI sub-index of one concentration (µg/m³). */
export function subIndex(concentration, bands) {
  const value = Math.floor(Math.max(0, concentration));
  for (const [index, [low, high]] of bands.entries()) {
    if (value <= high) {
      const [indexLow, indexHigh] = INDEX_BANDS[index];
      return Math.round(((indexHigh - indexLow) / (high - low)) * (value - low) + indexLow);
    }
  }
  return 100;
}

/** The CAQI of the readings: the worst of the dust sensors present, or null. */
export function caqiOf(values) {
  const indexes = [];
  for (const sensor of PM_SENSORS) {
    const parts = [];
    if (typeof values[sensor.pm25] === 'number') {
      parts.push(subIndex(values[sensor.pm25], PM25_BANDS));
    }
    if (typeof values[sensor.pm10] === 'number') {
      parts.push(subIndex(values[sensor.pm10], PM10_BANDS));
    }
    if (parts.length > 0) {
      indexes.push(Math.max(...parts));
    }
  }
  return indexes.length === 0 ? null : Math.max(...indexes);
}

/** The CAQI level of an index: very_low (0-24) to very_high (100). */
export function caqiLevel(index) {
  if (typeof index !== 'number' || !Number.isFinite(index)) {
    return null;
  }
  if (index >= 100) {
    return 'very_high';
  }
  return CAQI_LEVELS[Math.min(3, Math.floor(Math.max(0, index) / 25))];
}
