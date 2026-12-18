import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError } from 'axios';
import { inspect } from 'util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { MAX_RETRIES } from '../constants.js';

// Issue #105. Keep the real axios interceptor pipeline (bearer, 401 replay, 429 retry)
// and replace only the network adapter, as processing-v2.test.ts does.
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

const DATASET = 'https://api-dataset.transkribus.org';
const V1 = 'https://transkribus.eu/processing/v1';
const V2 = 'https://api-staging.transkribus.org/v2';
const TOKEN_URL = 'https://account.readcoop.eu/auth/realms/readcoop/protocol/openid-connect/token';

// SYNTHETIC bodies: the published Dataset OpenAPI 1.0.0 documents no response schema for
// these three routes, so these only exercise pass-through, not a vendor shape. Each test
// compares against a separately written literal, never against the object it served.
const LIST_BODY = [
  { id: 42, name: 'Ground truth A', extra: { nested: true } },
  { id: 'model_12', name: 'Model training data' },
];
const VERSIONS_BODY = {
  success: true,
  data: [{ id: '007', status: 'frozen' }, { id: 8, status: 'draft', label: null }],
  unknownField: 'kept',
};
const SPLITS_BODY = { success: true, data: { train: 120, validation: 0, test: 0 }, note: 'extra' };

let seen: WireConfig[];
const clients: Client[] = [];
const servers: McpServer[] = [];

function ok(config: WireConfig, data: unknown) {
  return { config, data, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' } };
}

function fail(config: WireConfig, status: number, data: unknown = {}, headers: Record<string, string> = {}) {
  return Promise.reject(new AxiosError('upstream secret detail', 'ERR_BAD_REQUEST', config as never,
    undefined, { config, status, statusText: 'secret', data, headers } as never));
}

function adapter(fn: Adapter) {
  setAdapter(async (config) => { seen.push(config); return fn(config); });
}

const isToken = (config: WireConfig) => String(config.url) === TOKEN_URL;
const apiCalls = () => seen.filter((config) => !isToken(config));
const tokenCalls = () => seen.filter(isToken);
// axios.getUri resolves base URL, path AND query parameters, so an unintended query fails too.
const fullUrl = (config: WireConfig) => axios.getUri(config as never);
const auth = (config: WireConfig) => (config.headers as Record<string, unknown>)['Authorization'];

async function service() {
  return import('../services/metagrapho.js');
}

async function connect(): Promise<Client> {
  const { registerDatasetTools } = await import('../tools/datasets.js');
  const server = new McpServer({ name: 'dataset-contract', version: '0.0.0' });
  registerDatasetTools(server);
  const client = new Client({ name: 'dataset-contract-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  clients.push(client);
  servers.push(server);
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

function text(result: Awaited<ReturnType<Client['callTool']>>): string {
  return (result.content as { type: string; text: string }[])[0].text;
}

/** Answer token requests with a password-grant body and API requests with `body`. */
function serve(body: unknown) {
  adapter(async (config) => isToken(config)
    ? ok(config, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 300 })
    : ok(config, JSON.stringify(body)));
}

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', 'v1');
  vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', 'test-bearer');
  vi.stubEnv('TRANSKRIBUS_USER', 'test@example.invalid');
  vi.stubEnv('TRANSKRIBUS_PASSWORD', 'test-password');
  vi.stubEnv('TRANSKRIBUS_PROCESSING_CLIENT_ID', undefined);
  seen = [];
  serve({});
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Dataset tools — MCP discovery', () => {
  it('publishes three read-only tools with their required IDs', async () => {
    const { tools } = await (await connect()).listTools();
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    expect(Object.keys(byName).sort()).toEqual([
      'transkribus_dataset_get_splits',
      'transkribus_dataset_list',
      'transkribus_dataset_list_versions',
    ]);
    const expected: Record<string, string[]> = {
      transkribus_dataset_list: [],
      transkribus_dataset_list_versions: ['datasetId'],
      transkribus_dataset_get_splits: ['datasetId', 'datasetVersionId'],
    };
    for (const [name, required] of Object.entries(expected)) {
      const tool = byName[name];
      expect(tool.annotations, name).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
      expect(tool.inputSchema.required ?? [], name).toEqual(required);
      expect(Object.keys(tool.inputSchema.properties ?? {}).sort(), name).toEqual([...required].sort());
    }
  });
});

describe('Dataset tools — wire contract', () => {
  it.each([
    ['transkribus_dataset_list', {}, '/v1/datasets'],
    ['transkribus_dataset_list_versions', { datasetId: 42 }, '/v1/datasets/42/versions'],
    ['transkribus_dataset_list_versions', { datasetId: '42' }, '/v1/datasets/42/versions'],
    ['transkribus_dataset_list_versions', { datasetId: 'model_12' }, '/v1/datasets/model_12/versions'],
    ['transkribus_dataset_list_versions', { datasetId: '0' }, '/v1/datasets/0/versions'],
    ['transkribus_dataset_get_splits', { datasetId: '007', datasetVersionId: '0' }, '/v1/datasets/007/versions/0/splits'],
    ['transkribus_dataset_get_splits', { datasetId: 42, datasetVersionId: 7 }, '/v1/datasets/42/versions/7/splits'],
    ['transkribus_dataset_get_splits', { datasetId: 'a:b', datasetVersionId: 'v%1' }, '/v1/datasets/a%3Ab/versions/v%251/splits'],
  ])('%s %j sends one GET to %s on the Dataset host', async (name, args, path) => {
    const result = await (await connect()).callTool({ name, arguments: args });
    expect(result.isError, text(result)).toBeFalsy();
    expect(apiCalls()).toHaveLength(1);
    const [call] = apiCalls();
    expect(call.method).toBe('get');
    expect(fullUrl(call)).toBe(DATASET + path);
    expect(auth(call)).toBe('Bearer test-bearer');
  });

  const INVALID = ['', '.', '..', 'a/b', ' ', 'a b', 0, -1, 1.5];
  it.each([
    ...INVALID.map((value) => ['transkribus_dataset_list_versions', { datasetId: value }] as const),
    ...INVALID.map((value) => ['transkribus_dataset_get_splits', { datasetId: value, datasetVersionId: 7 }] as const),
    ...INVALID.map((value) => ['transkribus_dataset_get_splits', { datasetId: 42, datasetVersionId: value }] as const),
  ])('%s rejects %j before any request', async (name, args) => {
    const result = await (await connect()).callTool({ name, arguments: args });
    expect(result.isError).toBe(true);
    expect(seen).toHaveLength(0);
  });
});

describe('Dataset tools — host-scoped bearer token', () => {
  it.each([
    ['v1', V1],
    ['v2', V2],
  ])('one token exchange serves both APIs; the Dataset bearer stays on its host (Processing %s)', async (backend, processingBase) => {
    vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', backend);
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    serve(SPLITS_BODY);
    const { datasetGet, metagraphoRequest } = await service();
    await Promise.all([datasetGet('/v1/datasets'), metagraphoRequest('GET', '/processes/1')]);

    expect(tokenCalls()).toHaveLength(1);
    const [token] = tokenCalls();
    expect(auth(token)).toBeUndefined();
    const form = new URLSearchParams(String(token.data));
    expect(form.get('grant_type')).toBe('password');
    expect(form.get('client_id')).toBe('processing-api-client');

    const dataset = apiCalls().find((config) => String(config.url).startsWith('/v1/datasets'))!;
    const processing = apiCalls().find((config) => String(config.url).startsWith('/processes'))!;
    expect(fullUrl(dataset)).toBe(DATASET + '/v1/datasets');
    expect(auth(dataset)).toBe('Bearer access-1');
    expect(dataset.maxRedirects).toBe(0);
    expect(fullUrl(processing)).toBe(processingBase + '/processes/1');
    expect(auth(processing)).toBe('Bearer access-1');
    expect(processing.maxRedirects).not.toBe(0);
  });

  it('uses TRANSKRIBUS_ACCESS_TOKEN without a token exchange', async () => {
    serve(LIST_BODY);
    await (await service()).datasetGet('/v1/datasets');
    expect(tokenCalls()).toHaveLength(0);
    expect(auth(apiCalls()[0])).toBe('Bearer test-bearer');
  });

  it('re-acquires once after a 401 and replays to the Dataset host', async () => {
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    adapter(async (config) => {
      if (isToken(config)) {
        const refresh = new URLSearchParams(String(config.data)).get('grant_type') === 'refresh_token';
        return ok(config, { access_token: refresh ? 'access-2' : 'access-1', refresh_token: 'refresh-1', expires_in: 300 });
      }
      return auth(config) === 'Bearer access-1' ? fail(config, 401) : ok(config, JSON.stringify(LIST_BODY));
    });
    const body = await (await service()).datasetGet('/v1/datasets');

    expect(body).toEqual([
      { id: 42, name: 'Ground truth A', extra: { nested: true } },
      { id: 'model_12', name: 'Model training data' },
    ]);
    expect(tokenCalls().map((config) => new URLSearchParams(String(config.data)).get('grant_type')))
      .toEqual(['password', 'refresh_token']);
    expect(apiCalls().map(fullUrl)).toEqual([DATASET + '/v1/datasets', DATASET + '/v1/datasets']);
    expect(apiCalls().map(auth)).toEqual(['Bearer access-1', 'Bearer access-2']);
  });

  it('rejects a second 401 for the same request with a fixed message', async () => {
    adapter(async (config) => fail(config, 401, { message: 'Rejected test-bearer' }));
    const err = await (await service()).datasetGet('/v1/datasets').catch((e: unknown) => e);
    expect(apiCalls()).toHaveLength(2);
    expect((err as Error).message).toBe('Dataset API request failed: HTTP 401');
    expect((err as Error).cause).toBeUndefined();
  });
});

describe('Dataset tools — error hygiene', () => {
  beforeEach(() => {
    adapter(async (config) => fail(config, 403, { message: 'Rejected test-bearer' }));
  });

  it('the service error carries only a fixed context and the status', async () => {
    const err = await (await service()).datasetGet('/v1/datasets').catch((e: unknown) => e);
    expect((err as Error).message).toBe('Dataset API request failed: HTTP 403');
    expect((err as Error).cause).toBeUndefined();
    expect(inspect(err, { depth: 10 })).not.toMatch(/Rejected|test-bearer|secret/);
  });

  it('the tool result is an error with the same fixed text', async () => {
    const result = await (await connect()).callTool({ name: 'transkribus_dataset_list', arguments: {} });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe('Error: Dataset API request failed: HTTP 403');
    expect(JSON.stringify(result)).not.toMatch(/Rejected|test-bearer|secret/);
  });
});

describe('Dataset tools — responses returned unchanged', () => {
  it('returns an array body as JSON text without structuredContent', async () => {
    serve(LIST_BODY);
    const result = await (await connect()).callTool({ name: 'transkribus_dataset_list', arguments: {} });
    expect(JSON.parse(text(result))).toEqual([
      { id: 42, name: 'Ground truth A', extra: { nested: true } },
      { id: 'model_12', name: 'Model training data' },
    ]);
    expect(result.structuredContent).toBeUndefined();
  });

  it.each([
    ['transkribus_dataset_list_versions', { datasetId: 42 }, VERSIONS_BODY, {
      success: true,
      data: [{ id: '007', status: 'frozen' }, { id: 8, status: 'draft', label: null }],
      unknownField: 'kept',
    }],
    ['transkribus_dataset_get_splits', { datasetId: 42, datasetVersionId: '007' }, SPLITS_BODY, {
      success: true, data: { train: 120, validation: 0, test: 0 }, note: 'extra',
    }],
  ])('%s returns an object body unchanged in text and structuredContent', async (name, args, body, expected) => {
    serve(body);
    const result = await (await connect()).callTool({ name, arguments: args });
    expect(JSON.parse(text(result))).toEqual(expected);
    expect(result.structuredContent).toEqual(expected);
  });
});

describe('Dataset tools — shared OIDC token errors', () => {
  it('names the Dataset API when no credentials are configured', async () => {
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    vi.stubEnv('TRANSKRIBUS_USER', undefined);
    vi.stubEnv('TRANSKRIBUS_PASSWORD', undefined);
    const err = await (await service()).datasetGet('/v1/datasets').catch((e: unknown) => e);
    expect((err as Error).message).toBe(
      'TRANSKRIBUS_USER and TRANSKRIBUS_PASSWORD environment variables are required ' +
      'for the Transkribus Processing, Credits and Dataset APIs, or set TRANSKRIBUS_ACCESS_TOKEN directly.'
    );
    expect(seen).toHaveLength(0);
  });

  it('reports a failed password grant without upstream detail', async () => {
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', undefined);
    adapter(async (config) => fail(config, 400, { error_description: 'Rejected test-password' }));
    const err = await (await service()).datasetGet('/v1/datasets').catch((e: unknown) => e);
    expect((err as Error).message).toBe('Transkribus OIDC authentication failed: HTTP 400');
    expect(apiCalls()).toHaveLength(0);
    expect(inspect(err, { depth: 10 })).not.toMatch(/Rejected|test-password|secret/);
  });
});

describe('429 exhaustion names the API it came from', () => {
  it.each([
    [
      'Processing API request failed: HTTP 429. The account has no credits left, or a usage limit applies. ' +
        'Check the balance in the Transkribus app. If there are credits, wait at least a minute before the next job.',
      (s: Awaited<ReturnType<typeof service>>) => s.metagraphoRequest('GET', '/processes/1'),
    ],
    [
      'Dataset API request failed: rate limited after maximum retries',
      (s: Awaited<ReturnType<typeof service>>) => s.datasetGet('/v1/datasets'),
    ],
  ])('%s', async (message, call) => {
    adapter(async (config) => fail(config, 429, {}, { 'retry-after': '0' }));
    const err = await call(await service()).catch((e: unknown) => e);
    expect(apiCalls()).toHaveLength(MAX_RETRIES + 1);
    expect((err as Error).message).toBe(message);
  });
});
