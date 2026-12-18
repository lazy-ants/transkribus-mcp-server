import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Both plaintext tools read `GET /collections/{collId}/{id}/{page}/text` and build the text
 * themselves (#137): TrpServer has no GET .../plaintext. The wire tests go through a real MCP
 * client to a local HTTP server that, like TrpServer, answers 405 to any other page route.
 */

const line = (text: string, index?: number) => ({
  ...(index === undefined ? {} : { custom: `readingOrder {index:${index};}` }),
  Word: [],
  TextEquiv: { Unicode: text },
});

const rig = vi.hoisted(() => ({
  server: null as import('node:http').Server | null,
  paths: [] as string[],
  pages: {} as Record<string, unknown>,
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
    const path = new URL(req.url ?? '', 'http://localhost').pathname;
    rig.paths.push(`${req.method} ${path}`);
    const pageNr = /^\/rest\/collections\/7\/42\/(\d+)\/text$/.exec(path)?.[1];
    const body = path === '/rest/collections/7/42/fulldoc'
      ? { pageList: { pages: Object.keys(rig.pages).map((nr) => ({ pageNr: Number(nr) })) } }
      : pageNr && rig.pages[pageNr];
    res.writeHead(body ? 200 : 405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body ?? { message: 'HTTP 405 Method Not Allowed' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  rig.server = server;
  const { port } = server.address() as import('node:net').AddressInfo;
  return { ...actual, TRANSKRIBUS_API_BASE: `http://127.0.0.1:${port}/rest` };
});

const { pageJsonToText } = await import('../page-text.js');
const { registerCollectionDocumentTools } = await import('../tools/collections-documents.js');
const { registerCollectionPageTools } = await import('../tools/collections-pages.js');

describe('pageJsonToText', () => {
  it('reads the example of the OpenAPI document, once', () => {
    expect(pageJsonToText({
      Metadata: { Creator: 'Transkribus' },
      Page: {
        imageFilename: 'page.jpg',
        TextRegion: [{
          id: 'r1',
          TextRegion: [],
          TextLine: [{ id: 'r1l1', Word: [], TextEquiv: { Unicode: 'Hello world' } }],
          TextEquiv: { Unicode: 'Hello world' },
        }],
      },
    })).toBe('Hello world');
  });

  it('orders regions by ReadingOrder, which wins over the custom attribute', () => {
    expect(pageJsonToText({
      Page: {
        ReadingOrder: { OrderedGroup: { RegionRefIndexed: [
          { index: 1, regionRef: 'a' }, { index: 0, regionRef: 'b' },
        ] } },
        TextRegion: [
          { id: 'a', custom: 'readingOrder {index:0;}', TextLine: [line('second')] },
          { id: 'b', custom: 'readingOrder {index:1;}', TextLine: [line('first')] },
        ],
      },
    })).toBe('first\nsecond');
  });

  it('orders regions and lines by the custom attribute, numerically, else keeps their order', () => {
    expect(pageJsonToText({
      Page: {
        TextRegion: [
          { custom: 'structure {type:heading;} readingOrder {index:10;}', TextLine: [line('c'), line('d')] },
          { custom: 'readingOrder {index:2;}', TextLine: [line('b', 10), line('a', 9)] },
        ],
      },
    })).toBe('a\nb\nc\nd');
  });

  it('puts a table at its place in the page, cells by row and column', () => {
    // As Transkribus writes it: ReadingOrder names the text regions only, but its indexes
    // count the tables too, which carry theirs in the custom attribute.
    const cell = (row: number, col: number) => ({ row, col, TextLine: [line(`r${row}c${col}`)] });
    expect(pageJsonToText({
      Page: {
        ReadingOrder: { OrderedGroup: { RegionRefIndexed: [{ index: 1, regionRef: 'text' }] } },
        TextRegion: [{ id: 'text', custom: 'readingOrder {index:1;}', TextLine: [line('between')] }],
        TableRegion: [
          { id: 't1', custom: 'readingOrder {index:0;}', TableCell: [cell(1, 0), cell(0, 1), cell(0, 0)] },
          { id: 't2', custom: 'readingOrder {index:2;}', TableCell: [cell(5, 0)] },
        ],
      },
    })).toBe('r0c0\nr0c1\nr1c0\nbetween\nr5c0');
  });

  it('includes nested regions, and the text of a region that has no lines', () => {
    expect(pageJsonToText({
      Page: {
        TextRegion: [
          { TextLine: [line('outer')], TextRegion: [{ TextLine: [line('inner')] }], TextEquiv: { Unicode: 'stale' } },
          { TextLine: [], TextEquiv: { Unicode: 'region only' } },
        ],
      },
    })).toBe('outer\ninner\nregion only');
  });

  it('accepts a single element that is not wrapped in an array', () => {
    expect(pageJsonToText({ Page: { TextRegion: { TextLine: line('only') } } })).toBe('only');
  });

  it('returns an empty text for a page without text', () => {
    expect(pageJsonToText({ Page: { TextRegion: [{ TextLine: [{ id: 'l' }, line('')] }] } })).toBe('');
  });

  it.each([null, '', '<PcGts/>', [], {}, { Page: null }])('refuses %j instead of reporting an empty page', (body) => {
    expect(() => pageJsonToText(body)).toThrow(/no Page element/);
  });
});

describe('plaintext tools — GET .../{page}/text', () => {
  const server = new McpServer({ name: 'page-text-test', version: '0.0.0' });
  registerCollectionDocumentTools(server);
  registerCollectionPageTools(server);
  const client = new Client({ name: 'page-text-client', version: '0.0.0' });

  beforeAll(async () => {
    vi.stubEnv('TRANSKRIBUS_SESSION_ID', 'local-page-text-session');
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
    rig.paths.length = 0;
    rig.pages = {
      1: { Page: { TextRegion: [{ TextLine: [line('eins'), line('zwei')] }] } },
      2: { Page: { TextRegion: [{ TextLine: [line('drei')] }] } },
    };
  });

  it('transkribus_page_get_plaintext returns the text itself, not JSON', async () => {
    const result = (await client.callTool({
      name: 'transkribus_page_get_plaintext', arguments: { collId: 7, id: 42, page: 1 },
    })) as CallToolResult;
    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: 'text', text: 'eins\nzwei' }]);
    expect(rig.paths).toEqual(['GET /rest/collections/7/42/1/text']);
  });

  it('transkribus_doc_get_plaintext reads the same route for every page', async () => {
    const result = (await client.callTool({
      name: 'transkribus_doc_get_plaintext', arguments: { collId: 7, id: 42 },
    })) as CallToolResult;
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      pageCount: 2, truncated: false, text: '--- page 1 ---\neins\nzwei\n--- page 2 ---\ndrei\n',
    });
    expect([...rig.paths].sort()).toEqual([
      'GET /rest/collections/7/42/1/text',
      'GET /rest/collections/7/42/2/text',
      'GET /rest/collections/7/42/fulldoc',
    ]);
  });
});
