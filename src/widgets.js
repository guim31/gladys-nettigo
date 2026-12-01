// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `air_quality`.
//
// The device box shows the numbers; the widget says what they mean. For the
// sensor box chosen in its settings:
//   - live tiles bound to the device features: PM2.5 and PM10 of the best dust
//     sensor of the box, and (unless hidden) the temperature and humidity of
//     its best climate sensor; they follow the published states with no
//     refresh;
//   - a status list: the CAQI with its level in colour, and the CO₂ when the
//     box has a MH-Z14A (green up to 800 ppm, orange up to 1000, red above);
//   - a caption when the box does not answer.
// The level is computed when the content is pulled: the hub asks for a
// refresh when it changes (src/hub.js), the TTL covers the rest.
//
// Budget (8 components, 2 texts): one heading, 4 tiles at most, one status
// list, one caption at most. Only the features the created device has are
// bound (the core does not check that a bound feature exists).
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { HUMIDITY_ORDER, MEASURES, PM_SENSORS, TEMPERATURE_ORDER, caqiLevel } from './nam/model.js';
import { WIDGET_KEY } from './hub.js';
import { LEVEL_TEXT } from './messages.js';

export const TTL_SECONDS = 120;

export const TEXT = {
  pick: {
    en: 'Choose a Nettigo Air Monitor in the settings of this widget.',
    fr: 'Choisissez un Nettigo Air Monitor dans les réglages de ce widget.',
    de: 'Wähle in den Einstellungen dieses Widgets einen Nettigo Air Monitor aus.',
    es: 'Elija un Nettigo Air Monitor en los ajustes de este widget.',
  },
  unknown: {
    en: 'This sensor is no longer in Gladys: choose another one in the settings of this widget.',
    fr: "Ce capteur n'est plus dans Gladys : choisissez-en un autre dans les réglages de ce widget.",
    de: 'Dieser Sensor ist nicht mehr in Gladys: Wähle in den Einstellungen dieses Widgets einen anderen aus.',
    es: 'Este sensor ya no está en Gladys: elija otro en los ajustes de este widget.',
  },
  unreachable: {
    en: 'The sensor does not answer: the values are the last ones read.',
    fr: 'Le capteur ne répond pas : les valeurs sont les dernières lues.',
    de: 'Der Sensor antwortet nicht: Die Werte sind die zuletzt gelesenen.',
    es: 'El sensor no responde: los valores son los últimos leídos.',
  },
  noReading: {
    en: 'No reading yet',
    fr: 'Pas encore de mesure',
    de: 'Noch kein Messwert',
    es: 'Aún sin medición',
  },
  caqi: { en: 'Air quality', fr: "Qualité de l'air", de: 'Luftqualität', es: 'Calidad del aire' },
  co2: { en: 'CO₂', fr: 'CO₂', de: 'CO₂', es: 'CO₂' },
  pm25: { en: 'PM2.5', fr: 'PM2,5', de: 'PM2,5', es: 'PM2,5' },
  pm10: { en: 'PM10', fr: 'PM10', de: 'PM10', es: 'PM10' },
  temperature: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
  humidity: { en: 'Humidity', fr: 'Humidité', de: 'Luftfeuchtigkeit', es: 'Humedad' },
};

export const LEVEL_COLORS = {
  very_low: WIDGET_COLORS.SUCCESS,
  low: WIDGET_COLORS.SUCCESS,
  medium: WIDGET_COLORS.WARNING,
  high: WIDGET_COLORS.DANGER,
  very_high: WIDGET_COLORS.DANGER,
};

const t = (text, language) => text[language] ?? text.en;

const formatNumber = (value, language) =>
  new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);

/** The colour of a CO₂ reading. */
export function co2Color(ppm) {
  if (ppm <= 800) {
    return WIDGET_COLORS.SUCCESS;
  }
  return ppm <= 1000 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.DANGER;
}

/** The tiles: `[featureKey, label]`, the best sensor of each quantity the device has. */
export function tilesOf(keys, { showClimate = true } = {}) {
  const has = (key) => keys.includes(key);
  const dust = PM_SENSORS.find((sensor) => has(sensor.pm25) || has(sensor.pm10));
  const tiles = [];
  if (dust && has(dust.pm25)) {
    tiles.push([dust.pm25, 'pm25']);
  }
  if (dust && has(dust.pm10)) {
    tiles.push([dust.pm10, 'pm10']);
  }
  if (showClimate) {
    const temperature = TEMPERATURE_ORDER.find(has);
    const humidity = HUMIDITY_ORDER.find(has);
    if (temperature) {
      tiles.push([temperature, 'temperature']);
    }
    if (humidity) {
      tiles.push([humidity, 'humidity']);
    }
  }
  return tiles;
}

/** The content of one widget instance (pure: the hub's view in, components out). */
export function buildContent(view, language = 'en', { showClimate = true } = {}) {
  const components = [{ type: 'text', variant: 'heading', text: view.name.slice(0, 40) }];
  for (const [key, label] of tilesOf(view.keys, { showClimate })) {
    components.push({
      type: 'value',
      label: t(TEXT[label], language),
      device_feature: `${view.deviceId}:${key}`,
    });
  }
  const caqi = view.values[MEASURES.CAQI];
  const level = caqiLevel(caqi);
  const items = [
    level
      ? {
          label: t(TEXT.caqi, language),
          value: `${t(LEVEL_TEXT[level], language)} · CAQI ${caqi}`,
          color: LEVEL_COLORS[level],
        }
      : {
          label: t(TEXT.caqi, language),
          value: t(TEXT.noReading, language),
          color: WIDGET_COLORS.NEUTRAL,
        },
  ];
  const co2 = view.values[MEASURES.MHZ14A_CO2];
  if (view.keys.includes(MEASURES.MHZ14A_CO2) && typeof co2 === 'number') {
    items.push({
      label: t(TEXT.co2, language),
      value: `${formatNumber(co2, language)} ppm`,
      color: co2Color(co2),
    });
  }
  components.push({ type: 'status', items });
  if (view.reachable === false) {
    components.push({ type: 'text', variant: 'caption', text: t(TEXT.unreachable, language) });
  }
  return { ttl_seconds: TTL_SECONDS, components };
}

const message = (text, language) => ({
  ttl_seconds: TTL_SECONDS,
  components: [{ type: 'text', variant: 'body', text: t(text, language) }],
});

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(hub, { settings, language = 'en' }) {
      const device = typeof settings?.device === 'string' ? settings.device : '';
      if (device === '') {
        return message(TEXT.pick, language);
      }
      const view = hub.view(device);
      if (!view) {
        return message(TEXT.unknown, language);
      }
      return buildContent(view, language, { showClimate: settings?.show_climate !== false });
    },
  },
};
