// -----------------------------------------------------------------------------
// The Nettigo Air Monitor hub: finds the sensor boxes, reads them, publishes
// their devices and states to Gladys, fires the scene triggers and answers the
// configuration action, the scene action and the widget. Everything the SDK
// handlers need goes through it (src/app.js wires it).
//
// Refresh: the devices are published with `should_poll: false` (the interval
// is mostly above a minute, the core's poll list stops there) and the hub reads
// every created box itself, at the configured interval. `onPoll` stays as a
// fallback, skipped when the timer has just read the box.
//
// Identity: a box is its MAC address, read on `/config` when it is found. The
// periodic reading only fetches `/data.json`, which has no identity: when it
// shows a measurement the box never reported, the MAC is checked again before
// anything is published (another box may have taken the address), and the
// scan every 30 minutes follows the address changes (DHCP).
//
// States: `publishChangedStates` sends only what changed, plus a heartbeat
// every 12 hours so a stable value never shows "no recent value" (48 h).
//
// Logs: at info, only the lifecycle (start, a box found, moved, lost or back,
// one line per user action). A failure that repeats at every cycle is logged
// once, then at debug, with one line at recovery (src/issues.js). The
// credentials are never logged.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { NamClient } from './nam/client.js';
import { MEASURES, MEASURE_ORDER, caqiLevel } from './nam/model.js';
import { buildDevice, defaultName, deviceIds, macOf } from './devices.js';
import { MDNS_TIMEOUT_SECONDS, mapLimit, mdnsHosts } from './discovery.js';
import { createIssueLog } from './issues.js';
import {
  ActionFailure,
  CONNECTION_TEXT,
  ERRORS,
  LEVEL_TEXT,
  REPORTS,
  join,
  render,
} from './messages.js';

const logger = createLogger({ name: 'nettigo' });

export const WIDGET_KEY = 'air_quality';
export const UNREACHABLE_TRIGGER = 'sensor_unreachable';
export const LEVEL_TRIGGER = 'air_quality_changed';

export const DEFAULT_TIMINGS = {
  // Boxes read at the same time.
  concurrency: 4,
  // Failed readings in a row before a box is declared unreachable.
  failuresBeforeUnreachable: 3,
  // New scan (mDNS + typed addresses), to follow DHCP changes and new boxes.
  rediscoveryMs: 30 * 60_000,
  // A scan asked by a box gone silent waits at least this since the last one.
  rescanGapMs: 5 * 60_000,
  heartbeatMs: 12 * 60 * 60_000,
  // requestWidgetRefresh is rate-limited to one call every 10 s by the core.
  widgetRefreshMs: 10_000,
};

const KNOWN_KEYS = new Set(MEASURE_ORDER);
const MAC = /^[0-9a-f]{12}$/;

export class Hub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {typeof fetch} [options.fetch] test seam for the HTTP client
   * @param {boolean} [options.timers] false: no background timer (tests drive the cycles)
   * @param {() => number} [options.now]
   * @param {object} [options.timings] DEFAULT_TIMINGS overrides
   */
  constructor({ gladys, store, fetch: fetchImpl, timers = true, now, timings }) {
    this.gladys = gladys;
    this.store = store;
    this.fetch = fetchImpl;
    this.timers = timers;
    this.now = now ?? (() => Date.now());
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.config = null;
    /** @type {Map<string, object>} box records, by MAC address */
    this.boxes = new Map();
    this.pollTimer = null;
    this.rediscoveryTimer = null;
    this.refreshTimer = null;
    this.running = null;
    // The background scan asked by a box gone silent (awaited by stop and the tests).
    this.rescan = null;
    this.lastScan = { mdns: 'not-run', at: -Infinity, auth: [] };
    this.lastRefreshAt = -Infinity;
    this.stopped = false;
    this.issues = createIssueLog(logger);
  }

  get periodMs() {
    return this.config.refreshSeconds * 1000;
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    this.config = config;
    await this.restore();
    this.restoreFromGladys();
    // The known boxes first, so their devices are there even if they are off.
    await this.publishDevices();
    await this.discover();
    await this.publishDevices();
    // The boxes that just answered the scan are not read twice.
    await this.runCycle();
    await this.publishTransports();
    await this.publishConnectionStatus();
    logger.info(`Started: ${this.boxes.size} sensor(s), read every ${config.refreshSeconds} s`);
    this.requestRefresh();
    this.schedule();
  }

  /** Reconnection (Gladys restarted): it may have lost what was published. */
  async resync(config) {
    this.config = config;
    this.gladys.forgetPublishedStates?.();
    await this.publishDevices();
    await this.runCycle({ force: true });
    await this.publishTransports();
    await this.publishConnectionStatus();
    this.requestRefresh();
  }

  async reconfigure(config) {
    const previous = this.config ?? config;
    this.config = config;
    const credentials =
      previous.username !== config.username || previous.password !== config.password;
    if (credentials) {
      for (const box of this.boxes.values()) {
        box.client = this.client(box.host);
      }
    }
    if (credentials || previous.hosts.join(',') !== config.hosts.join(',')) {
      await this.discover();
    }
    // A new language changes the names proposed to the boxes not added yet.
    await this.publishDevices();
    this.schedule();
    await this.publishConnectionStatus();
    this.requestRefresh();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    clearInterval(this.rediscoveryTimer);
    clearTimeout(this.refreshTimer);
    this.pollTimer = null;
    this.rediscoveryTimer = null;
    await this.running?.catch(() => {});
    await this.rescan;
    await this.store.flush();
  }

  schedule() {
    clearTimeout(this.pollTimer);
    this.pollTimer = null;
    if (!this.timers || this.stopped) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      await this.runCycle();
      this.schedule();
    }, this.periodMs);
    this.pollTimer.unref?.();
    if (!this.rediscoveryTimer) {
      this.rediscoveryTimer = setInterval(() => {
        this.rediscover().catch((err) => logger.debug(`Rediscovery failed: ${err.message}`));
      }, this.timings.rediscoveryMs);
      this.rediscoveryTimer.unref?.();
    }
  }

  client(host) {
    return new NamClient(host, {
      fetch: this.fetch,
      username: this.config?.username,
      password: this.config?.password,
    });
  }

  // --- Persistence -----------------------------------------------------------

  createRecord({ mac, host, firmware = null, keys = [] }) {
    return {
      mac,
      host,
      firmware,
      keys: keys.filter((key) => KNOWN_KEYS.has(key)),
      client: this.client(host),
      reachable: null,
      failures: 0,
      values: {},
      ageSeconds: null,
      level: null,
      pendingLevel: null,
      lastPolledAt: undefined,
      inFlight: null,
    };
  }

  async restore() {
    const data = await this.store.load();
    for (const [mac, saved] of Object.entries(data.sensors ?? {})) {
      if (!MAC.test(mac) || typeof saved?.host !== 'string') {
        continue;
      }
      this.boxes.set(
        mac,
        this.createRecord({
          mac,
          host: saved.host,
          firmware: typeof saved.firmware === 'string' ? saved.firmware : null,
          keys: Array.isArray(saved.keys) ? saved.keys : [],
        }),
      );
    }
  }

  /**
   * Boxes already created in Gladys but missing from /data (file lost):
   * rebuilt from their device parameters, so they keep being read.
   */
  restoreFromGladys() {
    for (const device of this.gladys.devices ?? []) {
      const mac = macOf(this.gladys, device.external_id);
      if (!mac || this.boxes.has(mac)) {
        continue;
      }
      const host = device.params?.find((param) => param.name === 'HOST')?.value;
      if (typeof host !== 'string' || host === '') {
        continue;
      }
      const prefix = `${device.external_id}:`;
      const keys = (device.features ?? [])
        .map((feature) => feature.external_id?.slice(prefix.length))
        .filter((key) => KNOWN_KEYS.has(key));
      this.boxes.set(mac, this.createRecord({ mac, host, keys }));
      this.save();
    }
  }

  save() {
    const sensors = {};
    for (const box of this.boxes.values()) {
      sensors[box.mac] = { host: box.host, firmware: box.firmware, keys: box.keys };
    }
    return this.store.save({ version: 1, sensors });
  }

  // --- Discovery -------------------------------------------------------------

  /**
   * Scan: mDNS through the Gladys core, the typed addresses and the known
   * ones. Resolves with the MAC addresses that answered.
   */
  async discover() {
    // Priority when one box answers on several addresses: the typed one, then
    // the one mDNS announces, then the one known from before.
    const hosts = [];
    const add = (host) => {
      if (!hosts.includes(host)) {
        hosts.push(host);
      }
    };
    this.config.hosts.forEach(add);
    (await this.scanMdns()).forEach(add);
    [...this.boxes.values()].forEach((box) => add(box.host));

    const results = await mapLimit(hosts, this.timings.concurrency, (host) => this.probe(host));
    const answered = new Set();
    const auth = [];
    for (const [index, result] of results.entries()) {
      if (result.error) {
        if (result.error.auth) {
          auth.push(hosts[index]);
        }
        logger.debug(`No Nettigo Air Monitor answer from ${hosts[index]}: ${result.error.message}`);
        continue;
      }
      const { mac, data, client } = result.value;
      if (answered.has(mac)) {
        continue;
      }
      answered.add(mac);
      await this.adopt(hosts[index], client, mac, data);
    }
    // A known box that does not answer the first scan after a start is
    // unreachable now, not "unknown" until three readings have failed.
    for (const box of this.boxes.values()) {
      if (box.reachable === null && !answered.has(box.mac)) {
        await this.reachabilityChanged(box, false);
      }
    }
    if (auth.length > 0) {
      this.issues.fail('auth', `${auth.join(', ')}: user name and password refused or missing`);
    } else {
      this.issues.ok('auth', 'Every sensor accepts the credentials again');
    }
    this.lastScan = { ...this.lastScan, at: this.now(), found: answered.size, auth };
    await this.save();
    return answered;
  }

  async scanMdns() {
    try {
      const results = await this.gladys.scanNetwork('mdns', {
        timeoutSeconds: MDNS_TIMEOUT_SECONDS,
      });
      const hosts = mdnsHosts(results);
      this.issues.ok('mdns', 'mDNS scan through Gladys works again');
      this.lastScan = { ...this.lastScan, mdns: 'ok' };
      logger.debug(`mDNS: ${hosts.length} Nettigo Air Monitor announcement(s)`);
      return hosts;
    } catch (err) {
      // 403: an older core, or the capture refused. Typed addresses still work.
      this.issues.fail('mdns', `mDNS scan through Gladys unavailable: ${err.message}`);
      this.lastScan = { ...this.lastScan, mdns: 'unavailable' };
      return [];
    }
  }

  /** Ask one address who it is: `{ mac, data, client }`. data.json first: cheap, and open. */
  async probe(host) {
    const client = this.client(host);
    const data = await client.getData();
    const mac = await client.getMac();
    return { mac, data, client };
  }

  /**
   * Take a probe answer: a new box is added, a known one found at a new
   * address (DHCP) moves there. The reading itself is applied too.
   */
  async adopt(host, client, mac, data) {
    let box = this.boxes.get(mac);
    if (!box) {
      box = this.createRecord({ mac, host });
      this.boxes.set(mac, box);
      logger.info(`${defaultName(mac)} found at ${host}`);
    } else if (box.host !== host) {
      logger.info(`${this.nameOf(box)} moved from ${box.host} to ${host}`);
      box.host = host;
    }
    box.client = client;
    box.lastPolledAt = this.now();
    await this.applyReading(box, data);
  }

  async rediscover() {
    await this.discover();
    // New boxes, and new addresses (DHCP) for the params of the created devices.
    await this.publishDevices();
    await this.publishTransports();
    await this.publishConnectionStatus();
  }

  // --- Devices ---------------------------------------------------------------

  async publishDevices() {
    // A box that has not measured anything yet has no feature to offer.
    const devices = [...this.boxes.values()]
      .filter((box) => box.keys.length > 0)
      .map((box) => buildDevice(this.gladys, box, this.config));
    await this.toGladys('publishDiscoveredDevices', devices).catch(() => {});
  }

  /** The device the user created for a box, or undefined. */
  createdDevice(box) {
    const id = deviceIds(this.gladys, box.mac).device;
    return (this.gladys.devices ?? []).find((device) => device.external_id === id);
  }

  /** The boxes whose device exists in Gladys: the ones worth reading. */
  createdBoxes() {
    return [...this.boxes.values()].filter((box) => this.createdDevice(box));
  }

  /** Feature keys of the created device of a box. */
  createdKeys(box) {
    const device = this.createdDevice(box);
    if (!device) {
      return [];
    }
    const prefix = `${device.external_id}:`;
    return (device.features ?? [])
      .map((feature) => feature.external_id)
      .filter((id) => typeof id === 'string' && id.startsWith(prefix))
      .map((id) => id.slice(prefix.length));
  }

  nameOf(box) {
    return this.createdDevice(box)?.name ?? defaultName(box.mac);
  }

  /** The box behind a device external id (a select value), or an ActionFailure. */
  boxOf(externalId) {
    const mac = macOf(this.gladys, externalId);
    const box = mac ? this.boxes.get(mac) : undefined;
    if (!box) {
      throw new ActionFailure(render(ERRORS, 'unknown'));
    }
    return box;
  }

  // --- Reading ---------------------------------------------------------------

  /**
   * One reading of every created box, a few at a time. Errors are logged
   * (never thrown). `force`: read even a box read moments ago.
   */
  runCycle({ force = false } = {}) {
    if (this.stopped) {
      return Promise.resolve();
    }
    const run = (async () => {
      if (this.gladys.connected === false) {
        logger.debug('Gladys unreachable: reading skipped');
        return;
      }
      // The created boxes, and those that have measured nothing yet: they get
      // their features (and appear in the Discover tab) at their first measurement.
      const boxes = [...this.boxes.values()].filter(
        (box) => box.keys.length === 0 || this.createdDevice(box),
      );
      await mapLimit(boxes, this.timings.concurrency, (box) => this.pollBox(box, { force }));
      logger.debug(`Reading cycle: ${boxes.length} sensor(s)`);
      this.issues.ok('cycle', 'Reading cycles work again');
    })().catch((err) => this.issues.fail('cycle', `Reading cycle failed: ${err.message}`, 'error'));
    const tracked = run.finally(() => {
      if (this.running === tracked) {
        this.running = null;
      }
    });
    this.running = tracked;
    return tracked;
  }

  /**
   * Read one box, unless it was read less than `minGap` periods ago. Forced:
   * waits for a reading in progress, then reads again.
   */
  async pollBox(box, { force = false, minGap = 0.5 } = {}) {
    while (box.inFlight && force) {
      await box.inFlight.catch(() => {});
    }
    if (box.inFlight) {
      return box.inFlight;
    }
    const last = box.lastPolledAt;
    if (!force && last !== undefined && this.now() - last < this.periodMs * minGap) {
      logger.debug(`${this.nameOf(box)}: read ${this.now() - last} ms ago, skipped`);
      return undefined;
    }
    box.lastPolledAt = this.now();
    box.inFlight = this.read(box).finally(() => {
      box.inFlight = null;
    });
    return box.inFlight;
  }

  async read(box) {
    let data;
    try {
      data = await box.client.getData();
      // A measurement this box never reported: make sure it is still this box.
      if (box.keys.length > 0 && Object.keys(data.values).some((key) => !box.keys.includes(key))) {
        const mac = await box.client.getMac();
        if (mac !== box.mac) {
          throw new Error(`another sensor (${mac.slice(-4)}) answers at ${box.host}`);
        }
      }
    } catch (err) {
      await this.readingFailed(box, err);
      return;
    }
    await this.applyReading(box, data);
  }

  async applyReading(box, data) {
    box.failures = 0;
    box.values = data.values;
    box.ageSeconds = data.ageSeconds;
    let changed = false;
    if (data.firmware && data.firmware !== box.firmware) {
      if (box.firmware) {
        logger.info(`${this.nameOf(box)} runs firmware ${data.firmware}`);
      }
      box.firmware = data.firmware;
      changed = true;
    }
    const newKeys = Object.keys(data.values).filter((key) => !box.keys.includes(key));
    if (newKeys.length > 0) {
      box.keys.push(...newKeys);
      changed = true;
    }
    if (changed) {
      this.save();
      // A new measurement is a new feature: Gladys offers "Update".
      await this.publishDevices();
    }
    await this.reachabilityChanged(box, true);
    await this.publishStates(box);
    await this.trackLevel(box);
  }

  async readingFailed(box, err) {
    box.failures += 1;
    if (err.auth) {
      this.issues.fail(`auth:${box.mac}`, `${this.nameOf(box)}: ${err.message}`);
    }
    logger.debug(`Reading of ${this.nameOf(box)} failed: ${err.message}`);
    if (box.failures < this.timings.failuresBeforeUnreachable) {
      return;
    }
    await this.reachabilityChanged(box, false);
    // Its address may have changed (DHCP): look again, not too often.
    if (!this.rescan && this.now() - this.lastScan.at >= this.timings.rescanGapMs) {
      this.lastScan = { ...this.lastScan, at: this.now() };
      this.rescan = this.rediscover()
        .catch((error) => logger.debug(`Rediscovery failed: ${error.message}`))
        .finally(() => {
          this.rescan = null;
        });
    }
  }

  async reachabilityChanged(box, reachable) {
    const before = box.reachable;
    if (before === reachable) {
      return;
    }
    box.reachable = reachable;
    const name = this.nameOf(box);
    if (reachable) {
      this.issues.ok(`auth:${box.mac}`, `${name} accepts the credentials again`);
      if (before === false) {
        logger.info(`${name} answers again`);
      }
    } else {
      logger.info(`${name} does not answer (${box.host})`);
      if (before === true && this.createdDevice(box)) {
        await this.toGladys('publishSceneEvent', UNREACHABLE_TRIGGER, {
          device: deviceIds(this.gladys, box.mac).device,
          name,
          address: box.host,
        }).catch(() => {});
      }
    }
    if (before !== null || !reachable) {
      await this.publishTransports([box]);
      await this.publishConnectionStatus();
    }
    this.requestRefresh();
  }

  /**
   * The CAQI level: the widget is refreshed when it changes, and the scene
   * trigger fires once a new level is confirmed by two readings in a row (a
   * dust sensor reading on the edge of a band would fire at every cycle). The
   * first level known after a start is taken silently.
   */
  async trackLevel(box) {
    const level = caqiLevel(box.values[MEASURES.CAQI]);
    if (!level || level === box.level) {
      box.pendingLevel = null;
      return;
    }
    if (box.level === null) {
      box.level = level;
      this.requestRefresh();
      return;
    }
    if (box.pendingLevel !== level) {
      box.pendingLevel = level;
      return;
    }
    const previous = box.level;
    box.level = level;
    box.pendingLevel = null;
    this.requestRefresh();
    if (!this.createdDevice(box)) {
      return;
    }
    const { language } = this.config;
    await this.toGladys('publishSceneEvent', LEVEL_TRIGGER, {
      device: deviceIds(this.gladys, box.mac).device,
      level,
      name: this.nameOf(box),
      level_label: LEVEL_TEXT[level][language],
      caqi: box.values[MEASURES.CAQI],
      previous_level: previous,
    }).catch(() => {});
  }

  // --- States ----------------------------------------------------------------

  /** The states of the created device of a box: only its features, only known values. */
  statesOf(box) {
    const ids = deviceIds(this.gladys, box.mac);
    return this.createdKeys(box)
      .filter((key) => typeof box.values[key] === 'number')
      .map((key) => ({ device_feature_external_id: ids.feature(key), state: box.values[key] }));
  }

  async publishStates(box) {
    const states = this.statesOf(box);
    if (states.length === 0) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.issues.ok('publish', 'Publishing the states works again');
    } catch (err) {
      // Sent again at the next cycle (the SDK forgets what Gladys refused).
      this.issues.fail('publish', `Publishing the states failed: ${err.message}`);
    }
  }

  async publishTransports(boxes = [...this.boxes.values()]) {
    const entries = boxes
      .filter((box) => box.reachable !== null && this.createdDevice(box))
      .map((box) => ({
        external_id: deviceIds(this.gladys, box.mac).device,
        transport: box.reachable ? 'local' : 'unreachable',
      }));
    for (let at = 0; at < entries.length; at += 100) {
      await this.toGladys('publishTransports', entries.slice(at, at + 100)).catch(() => {});
    }
  }

  async publishConnectionStatus() {
    const boxes = [...this.boxes.values()];
    let status = null;
    if (boxes.length === 0) {
      status =
        this.lastScan.auth.length > 0 ? CONNECTION_TEXT.credentials : CONNECTION_TEXT.noSensor;
    } else if (boxes.every((box) => box.reachable === false)) {
      status = CONNECTION_TEXT.noAnswer;
    }
    const args = status ? [false, status] : [true];
    await this.toGladys('setConnectionStatus', ...args).catch(() => {});
  }

  /**
   * A call to the Gladys host API. While Gladys restarts every call fails:
   * one warning when it starts, one info line when Gladys accepts them again.
   */
  async toGladys(method, ...args) {
    try {
      const result = await this.gladys[method](...args);
      this.issues.ok('gladys', 'Gladys accepts the updates again');
      return result;
    } catch (err) {
      this.issues.fail('gladys', `Gladys refused an update (${method}): ${err.message}`);
      throw err;
    }
  }

  // --- Gladys events -----------------------------------------------------------

  /**
   * The user added (or updated) a device: the SDK forgot its states, Gladys
   * dropped the ones sent before it existed. Read it now, send everything.
   */
  async onDeviceCreated(device) {
    const mac = macOf(this.gladys, device?.external_id);
    const box = mac ? this.boxes.get(mac) : undefined;
    if (!box) {
      return;
    }
    await this.pollBox(box, { force: true });
    await this.publishTransports([box]);
    this.requestRefresh();
  }

  /** onPoll of the core (fallback): skipped when the timer has just read the box. */
  async poll(device) {
    const mac = macOf(this.gladys, device?.external_id);
    const box = mac ? this.boxes.get(mac) : undefined;
    if (box) {
      await this.pollBox(box, { minGap: 0.9 });
    }
  }

  // --- Configuration action ------------------------------------------------------

  /** "Search": scan again and list the boxes. Throws (red) when none answers. */
  async searchReport() {
    await this.rediscover();
    const boxes = [...this.boxes.values()];
    const extras = [];
    if (this.lastScan.auth.length > 0) {
      extras.push(render(REPORTS, 'credentials', { list: this.lastScan.auth.join(', ') }));
    }
    if (this.lastScan.mdns === 'unavailable') {
      extras.push(render(REPORTS, 'noMdns'));
    }
    if (this.config.invalidHosts.length > 0) {
      extras.push(
        render(REPORTS, 'ignored', { list: this.config.invalidHosts.slice(0, 3).join(', ') }),
      );
    }
    const reachable = boxes.filter((box) => box.reachable === true).length;
    if (boxes.length === 0 || reachable === 0) {
      throw new ActionFailure(join(render(ERRORS, 'none'), ...extras));
    }
    const list = Object.fromEntries(
      Object.keys(REPORTS).map((language) => [
        language,
        `${boxes
          .slice(0, 8)
          .map((box) => {
            const state = box.reachable === true ? '' : `, ${REPORTS[language].unreachable}`;
            return `${this.nameOf(box)} (${box.host}${state})`;
          })
          .join(', ')}.`,
      ]),
    );
    const parts = [render(REPORTS, 'count', { total: boxes.length, reachable }), list];
    if (boxes.some((box) => box.keys.length > 0 && !this.createdDevice(box))) {
      parts.push(render(REPORTS, 'toDiscovery'));
    }
    return join(...parts, ...extras);
  }

  // --- Widget and scene action ---------------------------------------------------

  requestRefresh() {
    if (this.stopped) {
      return;
    }
    const now = this.now();
    const wait = this.lastRefreshAt + this.timings.widgetRefreshMs - now;
    if (wait <= 0) {
      this.lastRefreshAt = now;
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    } else if (this.timers && !this.refreshTimer) {
      this.refreshTimer = setTimeout(() => {
        this.refreshTimer = null;
        this.requestRefresh();
      }, wait);
      this.refreshTimer.unref?.();
    }
  }

  /** What the widget and the scene action see of one box, or null. */
  view(externalId) {
    const mac = macOf(this.gladys, externalId);
    const box = mac ? this.boxes.get(mac) : undefined;
    const device = box && this.createdDevice(box);
    if (!device) {
      return null;
    }
    return {
      name: device.name,
      deviceId: device.external_id,
      reachable: box.reachable,
      values: { ...box.values },
      keys: this.createdKeys(box),
    };
  }
}
