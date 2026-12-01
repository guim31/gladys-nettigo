// -----------------------------------------------------------------------------
// A fake Nettigo Air Monitor, answering like the NAMF firmware (and the airRohr
// firmware it forked from) as the Home Assistant library reads it:
//   - GET /data.json: the readings (a fixture of test/fixtures/nam), open even
//     when the web interface is protected, unless `protectData` is set;
//   - GET /config: an HTML page with the MAC address ("MAC: AA:BB:..." on NAMF,
//     "ID: 1234567 (aabbccddeeff)" on airRohr), 401 without the right
//     credentials when `auth` is set;
//   - any other route: 404.
//
// - `createFakeNetwork({ host: nam })` gives an in-memory `fetch`, for the
//   tests of the integration (fast, no socket, works with mocked timers);
// - `startFakeServer(nam)` serves the same box over real HTTP, for the tests
//   of the HTTP client, `npm run fake` and the Docker checks.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/nam/${name}`, import.meta.url), 'utf8'));

export class FakeNam {
  /**
   * @param {object} options
   * @param {object} options.data the /data.json document (a fixture)
   * @param {string} options.mac 12 hex digits (invented)
   * @param {'namf'|'airrohr'} [options.flavor] how /config shows the MAC
   * @param {{ username: string, password: string }|null} [options.auth]
   * @param {boolean} [options.protectData] /data.json asks for the credentials too
   */
  constructor({ data, mac, flavor = 'namf', auth = null, protectData = false }) {
    this.data = structuredClone(data);
    this.mac = mac;
    this.flavor = flavor;
    this.auth = auth;
    this.protectData = protectData;
    this.online = true;
    this.requests = [];
  }

  /** Change a reading: `nam.set('SDS_P2', '42.10')` (added when missing). */
  set(valueType, value) {
    const item = this.data.sensordatavalues.find((entry) => entry.value_type === valueType);
    if (item) {
      item.value = value;
    } else {
      this.data.sensordatavalues.push({ value_type: valueType, value });
    }
  }

  authorized(authorization) {
    if (!this.auth) {
      return true;
    }
    const expected = `Basic ${Buffer.from(`${this.auth.username}:${this.auth.password}`).toString('base64')}`;
    return authorization === expected;
  }

  configPage() {
    const upper = this.mac.toUpperCase().match(/../g).join(':');
    const line =
      this.flavor === 'airrohr' ? `<b>ID: 7654321 (${this.mac})</b><br/>` : `MAC: ${upper}<br/>`;
    return `<!DOCTYPE html><html><head><title>Nettigo Air Monitor</title></head><body><h2>Configuration</h2>${line}<form method="POST" action="/config"></form></body></html>`;
  }

  /** One request: `{ status, body, contentType }`. */
  handle(method, path, headers = {}) {
    this.requests.push({ method, path, authorization: headers.authorization ?? null });
    const unauthorized = { status: 401, body: '', contentType: 'text/plain' };
    if (method === 'GET' && path === '/data.json') {
      if (this.protectData && !this.authorized(headers.authorization)) {
        return unauthorized;
      }
      return { status: 200, body: JSON.stringify(this.data), contentType: 'application/json' };
    }
    if (method === 'GET' && path === '/config') {
      if (!this.authorized(headers.authorization)) {
        return unauthorized;
      }
      return { status: 200, body: this.configPage(), contentType: 'text/html' };
    }
    return { status: 404, body: 'Not found', contentType: 'text/plain' };
  }
}

const response = ({ status, body, contentType }) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
  text: async () => body,
});

/**
 * In-memory network: `hosts[host] = FakeNam`; an unknown host, or a box with
 * `online = false`, refuses the connection like a real fetch.
 */
export function createFakeNetwork(hosts = {}) {
  const network = {
    hosts: { ...hosts },
    requests: [],
    async fetch(url, init = {}) {
      const { host, pathname } = new URL(url);
      const method = init.method ?? 'GET';
      const authorization = init.headers?.Authorization;
      network.requests.push({ host, method, path: pathname, authorization: authorization ?? null });
      const nam = network.hosts[host];
      if (!nam || !nam.online) {
        const error = new TypeError('fetch failed');
        error.cause = { code: 'EHOSTUNREACH' };
        throw error;
      }
      return response(nam.handle(method, pathname, { authorization }));
    },
  };
  return network;
}

/** Serve one box over HTTP; resolves `{ host, close }`. */
export async function startFakeServer(nam, { port = 0, address = '127.0.0.1' } = {}) {
  const server = createServer((request, reply) => {
    const answer = nam.handle(request.method, new URL(request.url, 'http://x').pathname, {
      authorization: request.headers.authorization,
    });
    reply.writeHead(answer.status, {
      'Content-Type': answer.contentType,
      ...(answer.status === 401 ? { 'WWW-Authenticate': 'Basic realm="Login Required"' } : {}),
    });
    reply.end(answer.body);
  });
  await new Promise((resolve) => server.listen(port, address, resolve));
  return {
    host: `${address}:${server.address().port}`,
    server,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** The raw mDNS result the core would relay for a box at `host`. */
export function mdnsResult(host, nam) {
  const [address, port] = host.split(':');
  const id = nam.mac.slice(-6);
  return {
    name: `NAM-${id}`,
    host: `NAM-${id}.local`,
    addresses: [address, 'fe80::1'],
    port: port ? Number(port) : 80,
    txt: [],
  };
}
