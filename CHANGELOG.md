# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-01

### Added

- Nettigo Air Monitor (NAMF firmware) sensors read on the local network
  (`/data.json`), found automatically (mDNS) or by their IP address, and
  identified by their MAC address.
- One device per sensor box with the measurements it actually has: PM1, PM2.5
  and PM10 (SDS011, PMS, SPS30), temperature, humidity and pressure (BME280,
  BMP280, BMP180, SHT3x, HECA, DHT22, DS18B20), CO₂ (MH-Z14A), illuminance
  (BH1750) and Wi-Fi signal.
- The European air quality index CAQI, computed from the dust readings.
- Password-protected web interfaces (HTTP Basic authentication).
- An "Air quality (NAM)" dashboard widget, the scene triggers "Air quality
  changed" and "Sensor not answering", and the scene action "Get the air
  quality".
- Configuration action "Search for sensors", documentation in English, French,
  German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-nettigo/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-nettigo/releases/tag/v1.0.0
