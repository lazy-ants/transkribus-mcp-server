import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #104 — the TrpServer bearer token must reach only the API origin, also across
 * redirects. Real axios and its real http adapter (follow-redirects inside) talk
 * to loopback servers standing in for the API origin, so the redirect handling
 * under test is the one that ships. axios strips Authorization and Cookie on
 * every hop whose origin differs (an exact origin compare); follow-redirects on
 * its own would keep them for a subdomain, which is what case 3 pins.
 */

interface Hop {
  server: 'A' | 'B';
  host: string;
  path: string;
  authorization: string | null;
  cookie: string | null;
}

const rig = vi.hoisted(() => ({
  hops: [] as Hop[],
  servers: [] as import('node:http').Server[],
  portA: 0,
  portB: 0,
}));

vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    async getPassword(): Promise<null> {
      return null;
    }
  },
}));

// Test-only: resolve localhost and any *.localhost name to 127.0.0.1, so a
// subdomain hop needs no system DNS, and bypass any proxy from the developer's
// environment. Everything else about the client is production.
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  const lookup = async () => ({ address: '127.0.0.1', family: 4 });
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: Record<string, unknown> = {}) =>
        actual.default.create({ ...config, proxy: false, lookup } as never),
    },
  };
});

vi.mock('../constants.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../constants.js')>();
  const { createServer } = await import('node:http');

  const listen = (name: 'A' | 'B', route: (path: string) => string | null) => {
    const server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        const path = req.url ?? '';
        rig.hops.push({
          server: name,
          host: req.headers.host ?? '',
          path,
          authorization: req.headers.authorization ?? null,
          cookie: req.headers.cookie ?? null,
        });
        const location = route(path);
        if (location) {
          res.writeHead(302, { Location: location });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ landed: name }));
      });
    });
    rig.servers.push(server);
    return new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve((server.address() as import('node:net').AddressInfo).port));
    });
  };

  rig.portB = await listen('B', () => null);
  rig.portA = await listen('A', (path) => {
    if (path === '/TrpServer/rest/same-origin') return '/TrpServer/rest/landing';
    if (path === '/TrpServer/rest/other-port') return `http://localhost:${rig.portB}/landing`;
    if (path === '/TrpServer/rest/subdomain') return `http://api.localhost:${rig.portA}/TrpServer/rest/landing`;
    return null;
  });
  return { ...actual, TRANSKRIBUS_API_BASE: `http://localhost:${rig.portA}/TrpServer/rest` };
});

const { transkribusRequest } = await import('../services/transkribus.js');

const TOKEN = 'synthetic-trpserver-redirect-token-104';

describe('TrpServer bearer token across redirects (#104)', () => {
  beforeEach(() => {
    rig.hops.length = 0;
    vi.stubEnv('TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN', TOKEN);
    // Fallback credentials present, so a login attempt would be possible — and,
    // since each case asserts the exact hop list, visible.
    vi.stubEnv('TRANSKRIBUS_USER', 'synthetic-user');
    vi.stubEnv('TRANSKRIBUS_PASSWORD', 'synthetic-password');
    vi.stubEnv('TRANSKRIBUS_SESSION_ID', 'synthetic-session');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(() => {
    for (const server of rig.servers) server.close();
  });

  it('keeps the Bearer on a same-origin redirect', async () => {
    expect(await transkribusRequest('GET', '/same-origin')).toEqual({ landed: 'A' });
    expect(rig.hops.map((h) => [h.server, h.path, h.authorization, h.cookie])).toEqual([
      ['A', '/TrpServer/rest/same-origin', `Bearer ${TOKEN}`, null],
      ['A', '/TrpServer/rest/landing', `Bearer ${TOKEN}`, null],
    ]);
  });

  it('drops the Bearer on a redirect to another port', async () => {
    expect(await transkribusRequest('GET', '/other-port')).toEqual({ landed: 'B' });
    expect(rig.hops.map((h) => [h.server, h.path, h.authorization, h.cookie])).toEqual([
      ['A', '/TrpServer/rest/other-port', `Bearer ${TOKEN}`, null],
      ['B', '/landing', null, null],
    ]);
  });

  it('drops the Bearer on a redirect to a subdomain of the API host', async () => {
    expect(await transkribusRequest('GET', '/subdomain')).toEqual({ landed: 'A' });
    expect(rig.hops.map((h) => [h.host, h.path, h.authorization, h.cookie])).toEqual([
      [`localhost:${rig.portA}`, '/TrpServer/rest/subdomain', `Bearer ${TOKEN}`, null],
      [`api.localhost:${rig.portA}`, '/TrpServer/rest/landing', null, null],
    ]);
  });

});
