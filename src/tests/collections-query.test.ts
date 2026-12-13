import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Query contract of `GET /collections` (issue #106, TrpServer OpenAPI 4.70.0-SNAPSHOT).
 *
 * `role` is an OpenAPI string array and `collId` an int32 array, both with the
 * default form/explode style, which the JAX-RS server reads from repeated keys.
 * The assertions are made on the URL that actually reaches a local HTTP server:
 * axios is NOT stubbed, because its serializer is part of the contract. Tool
 * calls go through a real MCP client, so input validation runs as in production.
 */

type CapturedRequest = { method: string; url: string };

const rig = vi.hoisted(() => ({
  server: null as import('node:http').Server | null,
  requests: [] as CapturedRequest[],
}));

vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    async getPassword(): Promise<null> { return null; }
  },
}));

vi.mock('../constants.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../constants.js')>();
  const { createServer } = await import('node:http');
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      rig.requests.push({ method: req.method ?? '', url: req.url ?? '' });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ colId: 12, colName: 'Letters' }]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  rig.server = server;
  const { port } = server.address() as import('node:net').AddressInfo;
  return { ...actual, TRANSKRIBUS_API_BASE: `http://127.0.0.1:${port}/rest` };
});

const { registerCollectionCoreTools } = await import('../tools/collections-core.js');

const TOOL = 'transkribus_coll_list';
// paginationWithDefaults({ index: 0, nValues: 0 }) — the only keys sent when no filter is given.
const DEFAULT_QUERY_KEYS = ['index', 'nValues'];

const server = new McpServer({ name: 'collections-query-test', version: '0.0.0' });
registerCollectionCoreTools(server);
const client = new Client({ name: 'collections-query-client', version: '0.0.0' });

async function call(args: Record<string, unknown>): Promise<CallToolResult> {
  return (await client.callTool({ name: TOOL, arguments: args })) as CallToolResult;
}

/** Call the tool, require success, and return the one URL that reached the server. */
async function sent(args: Record<string, unknown>): Promise<URL> {
  const result = await call(args);
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  expect(rig.requests).toHaveLength(1);
  expect(rig.requests[0].method).toBe('GET');
  const url = new URL(rig.requests[0].url, 'http://localhost');
  expect(url.pathname).toBe('/rest/collections');
  return url;
}

/** Call the tool and require a validation error with no request on the wire. */
async function rejected(args: Record<string, unknown>): Promise<void> {
  const result = await call(args);
  expect(result.isError, `accepted ${JSON.stringify(args)}`).toBe(true);
  expect(rig.requests).toHaveLength(0);
}

function rawKeys(url: URL): string[] {
  return url.search.slice(1).split('&').map((pair) => decodeURIComponent(pair.split('=')[0]));
}

beforeAll(async () => {
  vi.stubEnv('TRANSKRIBUS_SESSION_ID', 'local-collections-query-session');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
});

afterAll(async () => {
  await client.close();
  await server.close();
  rig.server?.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  rig.requests.length = 0;
});

describe('tools/list contract for transkribus_coll_list', () => {
  type JsonSchema = { properties: Record<string, Record<string, unknown>>; required?: string[] };

  async function listedSchema(): Promise<JsonSchema> {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === TOOL);
    expect(tool, `${TOOL} is not listed`).toBeDefined();
    return tool!.inputSchema as unknown as JsonSchema;
  }

  function zodInputSchema(): JsonSchema {
    const tools = (server as unknown as { _registeredTools: Record<string, { inputSchema: z.ZodType }> })._registeredTools;
    return z.toJSONSchema(tools[TOOL].inputSchema, { io: 'input' }) as unknown as JsonSchema;
  }

  it.each([
    ['tools/list', listedSchema],
    ['z.toJSONSchema io:input', async () => zodInputSchema()],
  ])('%s: role and collId are optional arrays; the other inputs are unchanged', async (_label, load) => {
    const schema = await load();
    expect(schema.properties.role).toMatchObject({ type: 'array', items: { type: 'string' } });
    expect(schema.properties.role.description).toMatch(/one or more/i);
    expect(schema.properties.collId).toMatchObject({ type: 'array', items: { type: 'integer', exclusiveMinimum: 0 } });
    expect(schema.properties.collId.description).toMatch(/one or more/i);
    expect(schema.properties.filter).toMatchObject({ type: 'string' });
    expect(schema.properties.userid).toMatchObject({ type: 'integer' });
    expect(schema.properties.excludeEmpty).toMatchObject({ type: 'boolean' });
    expect(schema.properties.favorites).toMatchObject({ type: 'boolean' });
    expect(schema.properties.index).toMatchObject({ type: 'integer', default: 0 });
    expect(schema.properties.nValues).toMatchObject({ type: 'integer', default: 0 });
    expect(schema.required ?? []).toEqual([]);
  });
});

describe('GET /collections — query serialization on the wire', () => {
  it('sends several collection IDs as repeated collId keys, never bracketed', async () => {
    const url = await sent({ collId: [12, 34] });
    expect(url.search).not.toMatch(/\[|\]|%5B|%5D/i);
    expect(url.searchParams.getAll('collId')).toEqual(['12', '34']);
    expect(rawKeys(url).filter((k) => k === 'collId')).toHaveLength(2);
  });

  it('coerces string-encoded IDs inside the array', async () => {
    const url = await sent({ collId: ['12', 34] });
    expect(url.searchParams.getAll('collId')).toEqual(['12', '34']);
  });

  it('sends several roles as repeated role keys and keeps each value intact', async () => {
    const url = await sent({ role: ['Owner', 'Editor', 'a&b c'] });
    expect(url.search).not.toMatch(/\[|\]|%5B|%5D/i);
    expect(url.searchParams.getAll('role')).toEqual(['Owner', 'Editor', 'a&b c']);
    expect(rawKeys(url).filter((k) => k === 'role')).toHaveLength(3);
    expect(url.searchParams.has('b c')).toBe(false);
  });

  it('keeps the other filters, sorting and pagination alongside the arrays', async () => {
    const url = await sent({
      role: ['Owner'],
      collId: [12],
      filter: 'letters',
      userid: 7,
      excludeEmpty: true,
      favorites: false,
      index: 20,
      nValues: 10,
      sortColumn: 'colName',
      sortDirection: 'desc',
    });
    expect(Object.fromEntries(url.searchParams)).toEqual({
      role: 'Owner',
      collId: '12',
      filter: 'letters',
      userid: '7',
      excludeEmpty: 'true',
      favorites: 'false',
      index: '20',
      nValues: '10',
      sortColumn: 'colName',
      sortDirection: 'desc',
    });
    expect(rawKeys(url)).toHaveLength(10);
  });

  it('sends only the pagination defaults when no filter is given', async () => {
    const url = await sent({});
    expect(rawKeys(url).sort()).toEqual(DEFAULT_QUERY_KEYS);
    expect(url.searchParams.get('index')).toBe('0');
    expect(url.searchParams.get('nValues')).toBe('0');
  });

  it('drops empty arrays instead of sending empty keys', async () => {
    const url = await sent({ role: [], collId: [] });
    expect(rawKeys(url).sort()).toEqual(DEFAULT_QUERY_KEYS);
  });
});

describe('GET /collections — scalar backward compatibility', () => {
  it.each([
    ['role', 'Owner', ['Owner']],
    ['collId', '12', ['12']],
    ['collId', 12, ['12']],
  ])('%s: %j is sent as a one-element list', async (field, value, expected) => {
    const url = await sent({ [field]: value });
    expect(url.searchParams.getAll(field)).toEqual(expected);
  });
});

describe('GET /collections — rejected inputs never reach the server', () => {
  it.each([
    ['collId', ['abc']],
    ['collId', [0]],
    ['collId', [-1]],
    ['collId', [1.5]],
    ['collId', [null]],
    ['collId', [true]],
    ['collId', ['9007199254740993']],
    ['collId', 'abc'],
    ['collId', '12,34'],
    ['collId', true],
    ['role', [1]],
    ['role', [null]],
    ['role', [{ name: 'Owner' }]],
    ['role', true],
    ['role', 5],
  ])('%s: %j', async (field, value) => {
    await rejected({ [field]: value });
  });
});
