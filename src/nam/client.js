// -----------------------------------------------------------------------------
// HTTP client of one Nettigo Air Monitor (port 80). Read only: GET /data.json
// for the readings, GET /config for the MAC address. Nothing is ever written
// to the sensor.
//
// Authentication: the NAM web interface can be protected by a user name and a
// password (HTTP Basic). The firmware then refuses `/config` (401) without
// them, while `/data.json` usually stays open. The credentials, when set, go
// with every request, like the Home Assistant library does. They are never
// logged, and never part of an error message.
// -----------------------------------------------------------------------------

import { parseData, parseMac } from './model.js';

export const REQUEST_TIMEOUT_MS = 10_000;
// A NAM page is a few kilobytes: a far bigger answer is not one.
const MAX_BODY = 256 * 1024;

export class NamError extends Error {
  /**
   * @param {string} message never holds a secret
   * @param {{ unreachable?: boolean, status?: number|null, auth?: boolean, notNam?: boolean }} [details]
   */
  constructor(message, { unreachable = false, status = null, auth = false, notNam = false } = {}) {
    super(message);
    this.unreachable = unreachable;
    this.status = status;
    // 401: the credentials are missing or wrong.
    this.auth = auth;
    // The address answers, but not like a NAM.
    this.notNam = notNam;
  }
}

/** The value of an HTTP Basic `Authorization` header, or null without a user name. */
export function basicAuth(username, password) {
  if (typeof username !== 'string' || username === '') {
    return null;
  }
  const token = Buffer.from(`${username}:${password ?? ''}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

export class NamClient {
  /**
   * @param {string} host `ip` or `ip:port`
   * @param {object} [options]
   * @param {typeof fetch} [options.fetch]
   * @param {string} [options.username]
   * @param {string} [options.password]
   * @param {number} [options.timeoutMs]
   */
  constructor(host, { fetch: fetchImpl, username = '', password = '', timeoutMs } = {}) {
    this.host = host;
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.authorization = basicAuth(username, password);
    this.timeoutMs = timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  /** One GET; resolves with the body of a 200, rejects with a NamError. */
  async get(path) {
    let response;
    try {
      response = await this.fetch(`http://${this.host}${path}`, {
        method: 'GET',
        headers: this.authorization ? { Authorization: this.authorization } : {},
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const reason = err?.name === 'TimeoutError' ? 'no answer' : (err?.cause?.code ?? err.message);
      throw new NamError(`${this.host} unreachable (${reason})`, { unreachable: true });
    }
    let body;
    try {
      body = await response.text();
    } catch (err) {
      throw new NamError(`${this.host} cut the answer (${err.message})`, { unreachable: true });
    }
    if (response.status === 401) {
      throw new NamError(`${this.host}${path} asks for a user name and a password (HTTP 401)`, {
        status: 401,
        auth: true,
      });
    }
    if (response.status !== 200) {
      throw new NamError(`${this.host}${path} answered HTTP ${response.status}`, {
        status: response.status,
        notNam: response.status === 404,
      });
    }
    if (body.length > MAX_BODY) {
      throw new NamError(`${this.host}${path} answered a too large document`, { notNam: true });
    }
    return body;
  }

  /** The current readings: `{ firmware, ageSeconds, values }`. */
  async getData() {
    const body = await this.get('/data.json');
    try {
      return parseData(JSON.parse(body));
    } catch {
      throw new NamError(`${this.host}/data.json is not the one of a Nettigo Air Monitor`, {
        notNam: true,
      });
    }
  }

  /** The MAC address (12 lower-case hex digits) of the `/config` page. */
  async getMac() {
    const mac = parseMac(await this.get('/config'));
    if (!mac) {
      throw new NamError(`${this.host}/config shows no MAC address`, { notNam: true });
    }
    return mac;
  }
}
