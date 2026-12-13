import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Route contract of transkribus_doc_list_pages (issue #115, TrpServer OpenAPI
 * 4.70.0-SNAPSHOT).
 *
 * The tool used to send GET /collections/{collId}/{id}/list, which is the
 * deprecated document-metadata alias (getDocMdById2): it takes no query
 * parameters and returns trpDocMetadata, not pages. The page list is
 * GET /collections/{collId}/{id}/pages (getPagesFromPagesStr), which reads the
 * index, nValues, sortColumn and sortDirection the tool declares. Assertions are
 * made on the request that reaches a local HTTP server, through a real MCP
 * client, so routing and input validation run as in production.
 */

type CapturedRequest = { method: string; url: string };

const rig = vi.hoisted(() => ({
  server: null as import('node:http').Server | null,
  requests: [] as CapturedRequest[],
  pages: [
    { pageId: 101, pageNr: 1, imgFileName: 'p1.jpg', ctStatus: 'GT' },
    { pageId: 102, pageNr: 2, imgFileName: 'p2.jpg', ctStatus: 'NEW' },
  ],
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
      res.end(JSON.stringify(rig.pages));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  rig.server = server;
  const { port } = server.address() as import('node:net').AddressInfo;
  return { ...actual, TRANSKRIBUS_API_BASE: `http://127.0.0.1:${port}/rest` };
});

const { registerCollectionDocumentTools } = await import('../tools/collections-documents.js');

const TOOL = 'transkribus_doc_list_pages';

const server = new McpServer({ name: 'doc-list-pages-test', version: '0.0.0' });
registerCollectionDocumentTools(server);
const client = new Client({ name: 'doc-list-pages-client', version: '0.0.0' });

/** Call the tool, require success, and return the result plus the one URL that reached the server. */
async function sent(args: Record<string, unknown>): Promise<{ result: CallToolResult; url: URL }> {
  const result = (await client.callTool({ name: TOOL, arguments: args })) as CallToolResult;
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  expect(rig.requests).toHaveLength(1);
  expect(rig.requests[0].method).toBe('GET');
  return { result, url: new URL(rig.requests[0].url, 'http://localhost') };
}

beforeAll(async () => {
  vi.stubEnv('TRANSKRIBUS_SESSION_ID', 'local-doc-list-pages-session');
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

describe('transkribus_doc_list_pages — GET /collections/{collId}/{id}/pages', () => {
  it('sends the page-list route with the pagination params as the query, and returns the pages', async () => {
    const { result, url } = await sent({
      collId: 7, id: 42, index: 10, nValues: 5, sortColumn: 'pageNr', sortDirection: 'desc',
    });

    expect(url.pathname).toBe('/rest/collections/7/42/pages');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      index: '10', nValues: '5', sortColumn: 'pageNr', sortDirection: 'desc',
    });

    // An array response is passed through as text; structuredContent must stay unset.
    expect(result.structuredContent).toBeUndefined();
    const content = result.content as Array<{ type: string; text: string }>;
    expect(JSON.parse(content[0].text)).toEqual(rig.pages);
  });

  it('sends no query string when no pagination is given, leaving the server defaults (index 0, nValues -1)', async () => {
    const { url } = await sent({ collId: '7', id: '42' });

    expect(url.pathname).toBe('/rest/collections/7/42/pages');
    expect(url.search).toBe('');
  });
});
