# Nettigo Air Monitor for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com) that reads the
[Nettigo Air Monitor](https://air.nettigo.pl) (NAM) air quality sensors on your **local
network**, from the `/data.json` page of their firmware: no account, no cloud, no API key.

> **Developed without the hardware: feedback welcome.** The integration was written from the NAM
> firmware behaviour as the Home Assistant library reads it, and tested against a faithful fake
> sensor and the real answers recorded by that library, not against a real NAM nor a live Gladys.
> Tell us on the Gladys forum how it behaves with yours.

This integration is **not affiliated with Nettigo**.

## What it does

- **One device per sensor box**, found automatically (mDNS, `NAM-…` announcements relayed by the
  Gladys core) or added by its IP address, identified by its MAC address.
- The measurements of the sensors the box actually has: **PM1, PM2.5, PM10** (SDS011, PMS,
  SPS30), **temperature, humidity, pressure** (BME280, BMP280, BMP180, SHT3x, HECA, DHT22,
  DS18B20), **CO₂** (MH-Z14A), **illuminance** (BH1750), **Wi-Fi signal**; each feature names its
  sensor.
- The European air quality index **CAQI** (0-100), computed from the dust readings like the Home
  Assistant integration does.
- Password-protected web interfaces (HTTP Basic authentication).
- An **Air quality (NAM)** dashboard widget, the scene triggers **Air quality changed** (confirmed
  on two readings) and **Sensor not answering**, and the scene action **Get the air quality**
  (a sentence ready for a notification).

Read only: nothing is ever written to a sensor.

The user documentation, in [English](docs/en.md), [French](docs/fr.md), [German](docs/de.md) and
[Spanish](docs/es.md), is re-hosted by Gladys behind the **Documentation** link of the
Configuration screen.

An **airRohr** box (Sensor.Community firmware) and the public sensors of the Sensor.Community map
are covered by [gladys-sensor-community](https://github.com/guim31/gladys-sensor-community).

## Requirements

- Gladys Assistant **5.1.0** or later.
- A Nettigo Air Monitor (NAMF firmware) on the network of Gladys.

## Installation

In Gladys, open **Integrations → Install from GitHub** and enter
`https://github.com/guim31/gladys-nettigo`. Then open the Discover tab, or fill the Configuration
tab: see [the documentation](docs/en.md#configuration).

## Respect of the device

- One `GET /data.json` per sensor and per interval (2 minutes by default; the NAM measures every
  145 seconds), only for the sensors added to Gladys; `GET /config` only to identify a sensor.
- A search every 30 minutes, and when a sensor stops answering (5 minutes apart at least), to
  follow its address changes.

## Limits

- Gladys has no PM1 nor PM4 category: PM1 is a PM2.5-type feature named "PM1", PM4 is left out.
- The CAQI is computed on the NAM's measuring interval, not on hourly averages: an indication.
- One user name and password for every sensor.

## Development

```bash
npm install
npm run format:check   # Prettier
npm run lint           # ESLint
npm test               # node --test, against the SDK's fake Gladys and a fake NAM
npm run fake           # serve a fake NAM on http://127.0.0.1:8080 (see scripts/fake-nam.mjs)
npm run probe -- 192.0.2.20            # read a real NAM (read only)
npm run probe -- 192.0.2.20 --raw      # its raw answers, anonymized, for fixtures
```

The tests never touch the network. The architecture and the rules of the project are in
[`CLAUDE.md`](CLAUDE.md).

## Credits

- [Nettigo](https://nettigo.eu) for the Nettigo Air Monitor and its firmware.
- [`nettigo-air-monitor`](https://github.com/bieniu/nettigo-air-monitor) by Maciej Bieniek
  (Apache-2.0) and the Home Assistant [`nam` integration](https://www.home-assistant.io/integrations/nam/)
  (Apache-2.0): the reading of `/data.json` and `/config`, the mDNS marks, and three answers of
  their tests reused as fixtures (`test/fixtures/nam`).
- [`aqipy`](https://github.com/atmotube/aqipy) (Atmotube): the CAQI computation.
- The cover shows the official Nettigo Air Monitor logo, as published in the Home Assistant
  [brands](https://github.com/home-assistant/brands/tree/master/core_integrations/nam)
  repository; it belongs to Nettigo.
- Built from the official
  [JavaScript template](https://github.com/GladysAssistant/integration-template-js) and SDK
  [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

## License

[Apache-2.0](LICENSE)
