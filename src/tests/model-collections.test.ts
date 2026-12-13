import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Model ↔ collection tools (issue #116).
 *
 * `POST /models/{type}/{modelId}/collections` takes a TrpCollection body, whose
 * collection field is `colId` (TrpServer OpenAPI 4.70.0; the vendor's Java client
 * sends the same object). The request is captured on a local HTTP server, so the
 * assertion is on the bytes axios actually sent.
 */

type CapturedRequest = { method: string; url: string; contentType: string; body: string };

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
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      rig.requests.push({
        method: req.method ?? '',
        url: req.url ?? '',
        contentType: req.headers['content-type'] ?? '',
        body: Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  rig.server = server;
  const { port } = server.address() as import('node:net').AddressInfo;
  return { ...actual, TRANSKRIBUS_API_BASE: `http://127.0.0.1:${port}/rest` };
});

const { registerModelTools } = await import('../tools/models.js');

const server = new McpServer({ name: 'model-collections-test', version: '0.0.0' });
registerModelTools(server);
const client = new Client({ name: 'model-collections-client', version: '0.0.0' });

beforeAll(async () => {
  vi.stubEnv('TRANSKRIBUS_SESSION_ID', 'local-model-collections-session');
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

describe('transkribus_model_add_collection', () => {
  it('posts the collection as a TrpCollection body with colId', async () => {
    const result = (await client.callTool({
      name: 'transkribus_model_add_collection',
      arguments: { type: 'text', modelId: 51170, collId: 2001 },
    })) as CallToolResult;

    expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
    expect(rig.requests).toHaveLength(1);
    const [request] = rig.requests;
    expect(request.method).toBe('POST');
    expect(request.url).toBe('/rest/models/text/51170/collections');
    expect(request.contentType).toMatch(/^application\/json/);
    expect(JSON.parse(request.body)).toEqual({ colId: 2001 });
  });
});

describe('model collection tools in tools/list', () => {
  it('lists only the typed tools, not the legacy P2PaLA *_by_id ones', async () => {
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining([
      'transkribus_model_list_collections',
      'transkribus_model_add_collection',
      'transkribus_model_remove_collection',
    ]));
    for (const removed of [
      'transkribus_model_list_collections_by_id',
      'transkribus_model_add_collection_by_id',
      'transkribus_model_remove_collection_by_id',
    ]) {
      expect(names).not.toContain(removed);
    }
  });
});
