// -----------------------------------------------------------------------------
// Where to look for Nettigo Air Monitors: the mDNS announcements relayed by the
// Gladys core (`_http._tcp`, declared in the manifest `network_discovery`), the
// addresses typed in the configuration, and the addresses already known.
//
// The integration container sits on a bridge network: it never sees mDNS
// itself, the core browses for it (mediated network discovery). The NAM
// firmware announces its web interface as `_http._tcp` under the instance name
// `NAM-<chip id>`; Home Assistant matches the same name (`nam-*`) or a TXT
// `manufacturer=nettigo`. Many other devices announce `_http._tcp`: only those
// two marks are kept. Each address is then read over HTTP: the MAC address the
// sensor shows identifies it, whatever address it answers on.
// -----------------------------------------------------------------------------

import { parseMdnsTxt } from '@gladysassistant/integration-sdk';

export const MDNS_SERVICE = '_http._tcp';
export const MDNS_TIMEOUT_SECONDS = 5;

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** A NAM announcement: its instance name, or its TXT manufacturer. */
export function isNamAnnouncement(result) {
  const name = typeof result?.name === 'string' ? result.name : '';
  const host = typeof result?.host === 'string' ? result.host : '';
  const txt = parseMdnsTxt(Array.isArray(result?.txt) ? result.txt : []);
  return (
    /^nam-/i.test(name) ||
    /^nam-/i.test(host) ||
    String(txt.manufacturer ?? '').toLowerCase() === 'nettigo'
  );
}

/**
 * Hosts (`ip` or `ip:port`) from the raw results of `scanNetwork('mdns')`.
 * IPv4 only: a link-local IPv6 address cannot be reached from the container.
 * @param {Array} results `[{ name, host, addresses, port, txt }]`
 */
export function mdnsHosts(results) {
  const hosts = [];
  for (const result of Array.isArray(results) ? results : []) {
    if (!result || typeof result !== 'object' || !isNamAnnouncement(result)) {
      continue;
    }
    const addresses = Array.isArray(result.addresses) ? result.addresses : [];
    const ipv4 = addresses.find((address) => typeof address === 'string' && IPV4.test(address));
    if (!ipv4) {
      continue;
    }
    const port = Number.isInteger(result.port) && result.port !== 80 ? `:${result.port}` : '';
    const host = `${ipv4}${port}`;
    if (!hosts.includes(host)) {
      hosts.push(host);
    }
  }
  return hosts;
}

/**
 * Run `task` on every item, `limit` at a time; resolves with the results in
 * order (`{ value }` or `{ error }`).
 */
export async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = { value: await task(items[index]) };
      } catch (error) {
        results[index] = { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
