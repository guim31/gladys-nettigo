// -----------------------------------------------------------------------------
// Scene action (manifest `scene_actions`, Gladys 5.1+): `get_air_quality`.
//
// Gives a scene the air quality of one sensor box as outputs a notification
// can quote: "{{...summary}}" reads "Qualité de l'air bonne (CAQI 32) · PM2,5
// 8 µg/m³ · PM10 15 µg/m³". The devices already give each value to the scene
// conditions; what the action adds is the level as a word in the configured
// language and a ready-made sentence.
//
// A box that does not answer, or has no dust reading, fails the action (red in
// Gladys, logged by the scene): stale values are never passed on as current.
// -----------------------------------------------------------------------------

import { MEASURES, PM_SENSORS, caqiLevel } from './nam/model.js';
import { ActionFailure, ERRORS, LEVEL_TEXT, SUMMARY, render } from './messages.js';

export const GET_AIR_QUALITY = 'get_air_quality';

const PM_LABEL = { en: 'PM2.5', fr: 'PM2,5', de: 'PM2,5', es: 'PM2,5' };

const format = (value, language) =>
  new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);

/**
 * @param {import('./hub.js').Hub} hub
 * @param {{ device?: string }} fields
 */
export function getAirQuality(hub, fields) {
  const box = hub.boxOf(fields?.device);
  const view = hub.view(fields?.device);
  const name = view?.name ?? hub.nameOf(box);
  // The last reading failed: its values are no longer current.
  if (!view || box.reachable !== true || box.failures > 0) {
    throw new ActionFailure(render(ERRORS, 'noAnswer', { name }));
  }
  const caqi = view.values[MEASURES.CAQI];
  const level = caqiLevel(caqi);
  if (!level) {
    throw new ActionFailure(render(ERRORS, 'noReading', { name }));
  }
  const dust = PM_SENSORS.find(
    (sensor) =>
      typeof view.values[sensor.pm25] === 'number' || typeof view.values[sensor.pm10] === 'number',
  );
  const pm25 = view.values[dust.pm25];
  const pm10 = view.values[dust.pm10];
  const { language } = hub.config;
  const parts = [SUMMARY[language]({ level: LEVEL_TEXT[level][language], caqi })];
  if (typeof pm25 === 'number') {
    parts.push(`${PM_LABEL[language]} ${format(pm25, language)} µg/m³`);
  }
  if (typeof pm10 === 'number') {
    parts.push(`PM10 ${format(pm10, language)} µg/m³`);
  }
  const outputs = {
    caqi,
    level,
    level_label: LEVEL_TEXT[level][language],
    pm25: pm25 ?? null,
    pm10: pm10 ?? null,
    summary: parts.join(' · '),
  };
  // A measurement the box does not have is left out (null for the scene).
  return Object.fromEntries(Object.entries(outputs).filter(([, value]) => value !== null));
}

export const SCENE_ACTIONS = {
  [GET_AIR_QUALITY]: (hub, { fields }) => getAirQuality(hub, fields),
};
