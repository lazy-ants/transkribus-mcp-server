import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError } from 'axios';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { MAX_RETRIES } from '../constants.js';

// Same harness as processing-v2.test.ts: keep the real axios interceptors and
// query serialization, replace only the network adapter.
type WireConfig = Record<string, unknown>;
type Adapter = (config: WireConfig) => Promise<Record<string, unknown>>;
const { getAdapter, setAdapter } = vi.hoisted(() => {
  let current: Adapter;
  return { getAdapter: () => current, setAdapter: (adapter: Adapter) => { current = adapter; } };
});
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: WireConfig = {}) => actual.default.create({
        ...config,
        adapter: ((cfg: WireConfig) => getAdapter()(cfg)) as never,
      }),
    },
  };
});

const CREDITS = 'https://api-credit.transkribus.org';
const V2 = 'https://api-staging.transkribus.org/v2';
const TOKEN_URL = 'https://account.readcoop.eu/auth/realms/readcoop/protocol/openid-connect/token';
const TOOL = 'transkribus_credit_preview_costs';
const REQUIRED = { nrOfPages: 3, modelType: 'text', provider: 'transkribus', docType: 0 };
let seen: WireConfig[];
const clients: Client[] = [];
const servers: McpServer[] = [];

function ok(config: WireConfig, data: unknown) {
  return { config, data, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' } };
}

function fail(config: WireConfig, status: number, data: unknown = {}, responseHeaders: Record<string, string> = {}) {
  return Promise.reject(new AxiosError('upstream secret detail', 'ERR_BAD_REQUEST', config as never,
    undefined, { config, status, statusText: 'secret', data, headers: responseHeaders } as never));
}

function adapter(fn: Adapter) {
  setAdapter(async (config) => { seen.push(config); return fn(config); });
}

function headers(config: WireConfig): Record<string, unknown> {
  return config.headers as Record<string, unknown>;
}

/** The URL axios would put on the wire for a captured request config. */
function uri(config: WireConfig): URL {
  return new URL(axios.getUri(config as never));
}

function creditRequests(): WireConfig[] {
  return seen.filter((config) => config.url !== TOKEN_URL);
}

async function connect(): Promise<Client> {
  const { registerCreditTools } = await import('../tools/credits.js');
  const server = new McpServer({ name: 'credits-contract', version: '0.0.0' });
  registerCreditTools(server);
  const client = new Client({ name: 'credits-contract-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  clients.push(client);
  servers.push(server);
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

async function preview(args: Record<string, unknown>) {
  return (await connect()).callTool({ name: TOOL, arguments: args });
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', 'v1');
  vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', 'test-bearer');
  vi.stubEnv('TRANSKRIBUS_USER', 'test@example.invalid');
  vi.stubEnv('TRANSKRIBUS_PASSWORD', 'test-password');
  vi.stubEnv('TRANSKRIBUS_PROCESSING_CLIENT_ID', undefined);
  seen = [];
  adapter(async (config) => ok(config, JSON.stringify({ team: 0, scholar: 0, topup: 3, source: 'local' })));
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
  vi.unstubAllEnvs();
});

describe('cost preview discovery', () => {
  it('publishes the documented inputs, with exactly the four required ones', async () => {
    const { tools } = await (await connect()).listTools();
    const tool = tools.find((t) => t.name === TOOL)!;
    expect(tool).toBeDefined();
    expect([...(tool.inputSchema.required ?? [])].sort()).toEqual(['docType', 'modelType', 'nrOfPages', 'provider']);
    expect(Object.keys(tool.inputSchema.properties ?? {}).sort())
      .toEqual(['colId', 'credits', 'docType', 'modelId', 'modelType', 'nrOfPages', 'provider']);
    const props = tool.inputSchema.properties as Record<string, Record<string, unknown>>;
    expect(props.docType).toMatchObject({ type: 'integer', minimum: 0, maximum: 1 });
    expect(props.nrOfPages).toMatchObject({ type: 'integer' });
    expect(props.credits.enum).toEqual(['USER_ONLY', 'COLLECTION_ONLY']);
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(tool.description).toContain('no longer documents this API');
  });

  it('keeps the legacy TrpServer cost tool and its inputs', async () => {
    const { tools } = await (await connect()).listTools();
    const legacy = tools.find((t) => t.name === 'transkribus_credit_get_costs')!;
    expect(Object.keys(legacy.inputSchema.properties ?? {}).sort()).toEqual(['time', 'type']);
  });
});

describe('cost preview validation', () => {
  const { nrOfPages, modelType, provider, docType } = REQUIRED;
  it.each([
    ['nrOfPages missing', { modelType, provider, docType }],
    ['modelType missing', { nrOfPages, provider, docType }],
    ['provider missing', { nrOfPages, modelType, docType }],
    ['docType missing', { nrOfPages, modelType, provider }],
    ['docType 2', { ...REQUIRED, docType: 2 }],
    ['docType -1', { ...REQUIRED, docType: -1 }],
    ['docType 1.5', { ...REQUIRED, docType: 1.5 }],
    ['docType "2"', { ...REQUIRED, docType: '2' }],
    ['credits AUTO', { ...REQUIRED, credits: 'AUTO' }],
    ['nrOfPages 1.5', { ...REQUIRED, nrOfPages: 1.5 }],
    ['empty modelType', { ...REQUIRED, modelType: '' }],
    ['colId 0', { ...REQUIRED, colId: 0 }],
  ])('rejects %s before any request', async (_label, args) => {
    const result = await preview(args);
    expect(result.isError).toBe(true);
    expect(seen).toHaveLength(0);
  });
});

describe('cost preview query encoding', () => {
  it.each(['USER_ONLY', 'COLLECTION_ONLY'])('forwards every documented option, credits=%s', async (credits) => {
    const result = await preview({ nrOfPages: 12, modelType: 'text', provider: 'transkribus', docType: 1, colId: 101, modelId: 202, credits });
    expect(result.isError).not.toBe(true);
    expect(seen).toHaveLength(1);
    const url = uri(seen[0]);
    expect(seen[0].method).toBe('get');
    expect(url.origin + url.pathname).toBe(`${CREDITS}/costs`);
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      nrOfPages: '12', modelType: 'text', provider: 'transkribus', docType: '1', colId: '101', modelId: '202', credits,
    });
    expect([...url.searchParams.keys()]).toHaveLength(7);
  });

  it('sends nothing for omitted options and keeps docType 0', async () => {
    await preview(REQUIRED);
    expect(seen[0].params).toStrictEqual(REQUIRED);
    expect(Object.fromEntries(uri(seen[0]).searchParams)).toStrictEqual({
      nrOfPages: '3', modelType: 'text', provider: 'transkribus', docType: '0',
    });
  });

  it('coerces string-encoded numbers from MCP clients', async () => {
    await preview({ ...REQUIRED, nrOfPages: '7', docType: '0', colId: '42' });
    expect(seen[0].params).toStrictEqual({ ...REQUIRED, nrOfPages: 7, docType: 0, colId: 42 });
    expect(Object.fromEntries(uri(seen[0]).searchParams)).toStrictEqual({
      nrOfPages: '7', modelType: 'text', provider: 'transkribus', docType: '0', colId: '42',
    });
  });

  it('forwards colId without modelId when only one is given', async () => {
    await preview({ ...REQUIRED, colId: 5 });
    const params = uri(seen[0]).searchParams;
    expect(params.get('colId')).toBe('5');
    expect(params.has('modelId')).toBe(false);
  });
});

describe('cost preview response', () => {
  it('returns the vendor body unchanged, source and unknown fields included', async () => {
    const fixture = {
      team: { available: 10, consumed: 4 },
      scholar: { available: 0, consumed: 0 },
      topup: { available: 50, consumed: 8 },
      total: 12,
      source: 'legacy',
      vendorExtra: { nested: [1, { k: 'v' }] },
    };
    adapter(async (config) => ok(config, JSON.stringify(fixture)));
    const result = await preview(REQUIRED);
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toStrictEqual(fixture);
    expect(result.content).toStrictEqual([{ type: 'text', text: JSON.stringify(fixture, null, 2) }]);
  });

  it('adds no source field when the vendor sends none', async () => {
    const fixture = { team: 1, scholar: 2, topup: 3 };
    adapter(async (config) => ok(config, JSON.stringify(fixture)));
    const result = await preview(REQUIRED);
    expect(result.structuredContent).toStrictEqual(fixture);
  });
});

describe('cost preview bearer scope', () => {
  it.each(['v1', 'v2', 'not-a-backend'])('sends the bearer only to the Credits host (backend %s)', async (backend) => {
    vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', backend);
    const result = await preview(REQUIRED);
    expect(result.isError).not.toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0].baseURL).toBe(CREDITS);
    expect(uri(seen[0]).origin + uri(seen[0]).pathname).toBe(`${CREDITS}/costs`);
    expect(headers(seen[0]).Authorization).toBe('Bearer test-bearer');
    expect(headers(seen[0]).Cookie).toBeUndefined();
    expect(seen[0].maxRedirects).toBe(0);
  });

  it('exchanges account credentials for the bearer and calls nothing but /costs', async () => {
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    adapter(async (config) => config.url === TOKEN_URL
      ? ok(config, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 300 })
      : ok(config, JSON.stringify({ topup: 1 })));
    const result = await preview(REQUIRED);
    expect(result.isError).not.toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[0].url).toBe(TOKEN_URL);
    expect(headers(seen[0]).Authorization).toBeUndefined();
    expect(new URLSearchParams(String(seen[0].data)).get('client_id')).toBe('processing-api-client');
    expect(headers(seen[1]).Authorization).toBe('Bearer access-1');
    expect(uri(seen[1]).origin + uri(seen[1]).pathname).toBe(`${CREDITS}/costs`);
  });

  it('keeps the Processing and Credits clients on their own hosts in one session', async () => {
    vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', 'v2');
    adapter(async (config) => ok(config, JSON.stringify({ processId: 1, status: 'RUNNING' })));
    const service = await import('../services/metagrapho.js');
    await service.metagraphoRequest('GET', '/processes/1');
    await service.creditsCostPreview(REQUIRED);
    await service.metagraphoRequest('GET', '/processes/2');
    expect(seen.map((config) => uri(config).origin + uri(config).pathname)).toEqual([
      `${V2}/processes/1`, `${CREDITS}/costs`, `${V2}/processes/2`,
    ]);
    expect(seen.every((config) => headers(config).Authorization === 'Bearer test-bearer')).toBe(true);
  });
});

describe('cost preview errors', () => {
  it('re-acquires the token once after a 401 and replays the same request', async () => {
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    let grants = 0;
    let calls = 0;
    adapter(async (config) => {
      if (config.url === TOKEN_URL) {
        grants += 1;
        return ok(config, { access_token: `access-${grants}`, refresh_token: 'held-refresh', expires_in: 300 });
      }
      calls += 1;
      return calls === 1 ? fail(config, 401) : ok(config, JSON.stringify({ topup: 2 }));
    });
    const result = await preview({ ...REQUIRED, credits: 'USER_ONLY' });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toStrictEqual({ topup: 2 });
    const requests = creditRequests();
    expect(requests.map((config) => headers(config).Authorization)).toEqual(['Bearer access-1', 'Bearer access-2']);
    expect(uri(requests[1]).href).toBe(uri(requests[0]).href);
    expect(uri(requests[0]).searchParams.get('credits')).toBe('USER_ONLY');
    expect(requests.map((config) => config.maxRedirects)).toEqual([0, 0]);
  });

  it('gives up after a second 401 with a fixed message', async () => {
    adapter((config) => fail(config, 401, { message: 'test-bearer rejected' }));
    const result = await preview(REQUIRED);
    expect(result.isError).toBe(true);
    expect(result.content).toStrictEqual([{ type: 'text', text: 'Error: Credits API request failed: HTTP 401' }]);
    expect(seen).toHaveLength(2);
  });

  it('retries a 429 to the same URL', async () => {
    let calls = 0;
    adapter(async (config) => {
      calls += 1;
      return calls === 1 ? fail(config, 429, {}, { 'retry-after': '0' }) : ok(config, JSON.stringify({ topup: 4 }));
    });
    const result = await preview(REQUIRED);
    expect(result.isError).not.toBe(true);
    expect(seen).toHaveLength(2);
    expect(uri(seen[1]).href).toBe(uri(seen[0]).href);
    expect(seen.map((config) => config.maxRedirects)).toEqual([0, 0]);
    expect(seen.map((config) => headers(config).Authorization)).toEqual(['Bearer test-bearer', 'Bearer test-bearer']);
  });

  it.each([403, 500])('reports HTTP %i without upstream detail or the bearer', async (status) => {
    adapter((config) => fail(config, status, { message: 'Rejected test-bearer', error: 'upstream secret detail' }));
    const result = await preview(REQUIRED);
    expect(result.isError).toBe(true);
    expect(result.content).toStrictEqual([{ type: 'text', text: `Error: Credits API request failed: HTTP ${status}` }]);
    expect(result.structuredContent).toBeUndefined();
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('test-bearer');
    expect(serialized).not.toContain('upstream secret detail');
  });

  it('reports a transport failure without its detail', async () => {
    adapter((config) => Promise.reject(new AxiosError('test-bearer', 'ENOTFOUND', config as never)));
    const result = await preview(REQUIRED);
    expect(result.content).toStrictEqual([{ type: 'text', text: 'Error: Credits API request failed: no response from the server' }]);
  });

  it('names the shared OIDC grant when the password grant fails', async () => {
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    adapter((config) => fail(config, 401, { error_description: 'Rejected test-password' }));
    const result = await preview(REQUIRED);
    expect(result.content).toStrictEqual([{ type: 'text', text: 'Error: Transkribus OIDC authentication failed: HTTP 401' }]);
    expect(creditRequests()).toHaveLength(0);
    expect(JSON.stringify(result)).not.toContain('test-password');
  });

  it('asks for credentials without sending anything when none are configured', async () => {
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    vi.stubEnv('TRANSKRIBUS_USER', undefined);
    vi.stubEnv('TRANSKRIBUS_PASSWORD', undefined);
    const result = await preview(REQUIRED);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('required for the Transkribus Processing and Credits APIs');
    expect(seen).toHaveLength(0);
  });
});

describe('429 exhaustion names the API it came from', () => {
  type Service = typeof import('../services/metagrapho.js');
  it.each([
    [
      'Processing API request failed: HTTP 429. The account has no credits left, or a usage limit applies. ' +
        'Check the balance in the Transkribus app. If there are credits, wait at least a minute before the next job.',
      (s: Service) => s.metagraphoRequest('GET', '/processes/1'),
    ],
    [
      'Credits API request failed: rate limited after maximum retries',
      (s: Service) => s.creditsCostPreview(REQUIRED),
    ],
  ])('%s', async (message, call) => {
    adapter((config) => fail(config, 429, {}, { 'retry-after': '0' }));
    const err = await call(await import('../services/metagrapho.js')).catch((e: unknown) => e);
    expect(seen).toHaveLength(MAX_RETRIES + 1);
    expect((err as Error).message).toBe(message);
  });
});
