// -----------------------------------------------------------------------------
// The Gladys device of one Nettigo Air Monitor.
//
// One device per sensor box, identified by its MAC address:
// `gladys.externalIds('nam', mac)`. The features are the measurements the box
// was ever seen reporting (kept in /data): a NAM only has the sensors its
// owner soldered on, so nothing is guessed, and a box read right after a boot,
// before its first measurement, keeps its features.
//
// One feature per sensor and measurement, the sensor in its name ("PM2.5
// (SDS011)", "Temperature (BME280)"): a box often carries two temperature
// sensors (a BME280 inside, a SHT3x outside), and their values differ.
//
// Categories (couples of test/fixtures/gladys-feature-table.json):
//   - PM1 has no category of its own in Gladys: `pm25-sensor`, like the core's
//     own Matter mapping of the PM1 cluster; its name says PM1.
//   - The CAQI (src/nam/model.js) is `airquality-sensor/aqi`, 0 to 100.
//   - Pressures are converted from pascals to hPa; the Wi-Fi signal is in dBm.
//   - The temperatures are in °C on the wire: Gladys converts them for the
//     users who want °F.
//
// The container reads the boxes itself (src/hub.js) at the configured
// interval, mostly above a minute: `should_poll: false`, no `poll_frequency`.
// -----------------------------------------------------------------------------

import { MEASURES, MEASURE_ORDER } from './nam/model.js';

export const DEVICE_TYPE = 'nam';

// The sensor behind each measurement (a brand or a part number: never translated).
const SENSOR_OF = {
  [MEASURES.SPS30_PM1]: 'SPS30',
  [MEASURES.SPS30_PM25]: 'SPS30',
  [MEASURES.SPS30_PM10]: 'SPS30',
  [MEASURES.PMS_PM1]: 'PMS',
  [MEASURES.PMS_PM25]: 'PMS',
  [MEASURES.PMS_PM10]: 'PMS',
  [MEASURES.SDS011_PM25]: 'SDS011',
  [MEASURES.SDS011_PM10]: 'SDS011',
  [MEASURES.MHZ14A_CO2]: 'MH-Z14A',
  [MEASURES.SHT3X_TEMPERATURE]: 'SHT3x',
  [MEASURES.SHT3X_HUMIDITY]: 'SHT3x',
  [MEASURES.BME280_TEMPERATURE]: 'BME280',
  [MEASURES.BME280_HUMIDITY]: 'BME280',
  [MEASURES.BME280_PRESSURE]: 'BME280',
  [MEASURES.HECA_TEMPERATURE]: 'HECA',
  [MEASURES.HECA_HUMIDITY]: 'HECA',
  [MEASURES.DHT22_TEMPERATURE]: 'DHT22',
  [MEASURES.DHT22_HUMIDITY]: 'DHT22',
  [MEASURES.BMP280_TEMPERATURE]: 'BMP280',
  [MEASURES.BMP280_PRESSURE]: 'BMP280',
  [MEASURES.BMP180_TEMPERATURE]: 'BMP180',
  [MEASURES.BMP180_PRESSURE]: 'BMP180',
  [MEASURES.DS18B20_TEMPERATURE]: 'DS18B20',
  [MEASURES.BH1750_ILLUMINANCE]: 'BH1750',
};

// What is measured, per language.
const QUANTITY = {
  en: {
    pm1: 'PM1',
    pm25: 'PM2.5',
    pm10: 'PM10',
    co2: 'CO₂',
    temperature: 'Temperature',
    humidity: 'Humidity',
    pressure: 'Pressure',
    illuminance: 'Illuminance',
    caqi: 'Air quality index (CAQI)',
    wifi: 'Wi-Fi signal',
  },
  fr: {
    pm1: 'PM1',
    pm25: 'PM2,5',
    pm10: 'PM10',
    co2: 'CO₂',
    temperature: 'Température',
    humidity: 'Humidité',
    pressure: 'Pression',
    illuminance: 'Luminosité',
    caqi: "Indice de qualité de l'air (CAQI)",
    wifi: 'Signal Wi-Fi',
  },
  de: {
    pm1: 'PM1',
    pm25: 'PM2,5',
    pm10: 'PM10',
    co2: 'CO₂',
    temperature: 'Temperatur',
    humidity: 'Luftfeuchtigkeit',
    pressure: 'Luftdruck',
    illuminance: 'Helligkeit',
    caqi: 'Luftqualitätsindex (CAQI)',
    wifi: 'WLAN-Signal',
  },
  es: {
    pm1: 'PM1',
    pm25: 'PM2,5',
    pm10: 'PM10',
    co2: 'CO₂',
    temperature: 'Temperatura',
    humidity: 'Humedad',
    pressure: 'Presión',
    illuminance: 'Iluminancia',
    caqi: 'Índice de calidad del aire (CAQI)',
    wifi: 'Señal Wi-Fi',
  },
};

/** The quantity of a measurement key: `bme280_temperature` → `temperature`. */
export function quantityOf(key) {
  if (key === MEASURES.CAQI) {
    return 'caqi';
  }
  if (key === MEASURES.WIFI_SIGNAL) {
    return 'wifi';
  }
  return key.slice(key.lastIndexOf('_') + 1);
}

// Feature names, frozen at creation (config `language`, French by default).
export const NAMES = Object.fromEntries(
  Object.entries(QUANTITY).map(([language, quantities]) => [
    language,
    Object.fromEntries(
      MEASURE_ORDER.map((key) => {
        const quantity = quantities[quantityOf(key)];
        return [key, SENSOR_OF[key] ? `${quantity} (${SENSOR_OF[key]})` : quantity];
      }),
    ),
  ]),
);

const sensor = (category, type, min, max, unit) => ({
  category,
  type,
  min,
  max,
  ...(unit ? { unit } : {}),
  read_only: true,
  has_feedback: false,
  keep_history: true,
});

// Bounds: the sensors' measuring ranges (the gauge needle is placed with them).
const SPEC_OF_QUANTITY = {
  pm1: sensor('pm25-sensor', 'decimal', 0, 1000, 'microgram-per-cubic-meter'),
  pm25: sensor('pm25-sensor', 'decimal', 0, 1000, 'microgram-per-cubic-meter'),
  pm10: sensor('pm10-sensor', 'decimal', 0, 1000, 'microgram-per-cubic-meter'),
  co2: sensor('co2-sensor', 'integer', 0, 5000, 'ppm'),
  temperature: sensor('temperature-sensor', 'decimal', -40, 85, 'celsius'),
  humidity: sensor('humidity-sensor', 'decimal', 0, 100, 'percent'),
  pressure: sensor('pressure-sensor', 'decimal', 300, 1100, 'hPa'),
  illuminance: sensor('light-sensor', 'decimal', 0, 65535, 'lux'),
  caqi: sensor('airquality-sensor', 'aqi', 0, 100),
  wifi: sensor('signal', 'integer', -100, -30),
};

const SPECS = Object.fromEntries(
  MEASURE_ORDER.map((key) => [key, { ...SPEC_OF_QUANTITY[quantityOf(key)] }]),
);
// The DS18B20 is a waterproof probe: wider range.
SPECS[MEASURES.DS18B20_TEMPERATURE].min = -55;
SPECS[MEASURES.DS18B20_TEMPERATURE].max = 125;

export const deviceIds = (gladys, mac) => gladys.externalIds(DEVICE_TYPE, mac);

/** The MAC address behind a device external id, or null. */
export function macOf(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  const prefix = deviceIds(gladys, '').device;
  if (!externalId.startsWith(prefix)) {
    return null;
  }
  const rest = externalId.slice(prefix.length);
  return /^[0-9a-f]{12}$/.test(rest) ? rest : null;
}

/** The measurement keys of a sensor's device, in publication order. */
export function measureKeys(keys) {
  const known = new Set(keys);
  return MEASURE_ORDER.filter((key) => known.has(key));
}

/** Name proposed for a new device: the product and the end of the MAC. */
export function defaultName(mac) {
  return `Nettigo Air Monitor ${mac.slice(-4)}`;
}

/** "aabbccddeeff" → "AA:BB:CC:DD:EE:FF". */
export const formatMac = (mac) => mac.toUpperCase().match(/../g).join(':');

/**
 * @param {object} gladys GladysIntegration (externalIds)
 * @param {{ mac: string, host: string, firmware?: string|null, keys: string[] }} box
 * @param {{ language: string }} config
 */
export function buildDevice(gladys, box, config) {
  const ids = deviceIds(gladys, box.mac);
  const names = NAMES[config.language] ?? NAMES.en;
  const params = [
    { name: 'HOST', value: box.host },
    { name: 'MAC', value: formatMac(box.mac) },
  ];
  if (box.firmware) {
    params.push({ name: 'FIRMWARE', value: box.firmware });
  }
  return {
    name: defaultName(box.mac),
    external_id: ids.device,
    model: 'Nettigo Air Monitor',
    should_poll: false,
    params,
    features: measureKeys(box.keys).map((key) => ({
      name: names[key],
      external_id: ids.feature(key),
      ...SPECS[key],
    })),
  };
}
