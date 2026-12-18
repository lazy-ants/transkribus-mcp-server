import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { registerAll, fullEntry, transcriptionEntry, type ToolRegistrar } from '../entries.js';

// Transkribus announced the retirement of text recognition on stored collection
// documents (#103) and later took the announcement down (#139). The wording is
// spelled out here rather than imported from the tool modules, so the test fails if
// the notice disappears from discovery.
const NOTICE = 'Transkribus announced the retirement of stored-document recognition without a date and no longer publishes that announcement';
const RETIRING_TOOLS = ['transkribus_pylaia_recognize', 'transkribus_recog_run_trhtr'];

const open: Array<{ close(): Promise<void> }> = [];

async function listTools(entry: readonly ToolRegistrar[]): Promise<Tool[]> {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerAll(server, entry);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  open.push(client, server);
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return (await client.listTools()).tools;
}

describe('announced retirement of stored-document recognition in tool discovery (#103, #139)', () => {
  beforeEach(() => vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', 'v1'));
  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(open.splice(0).map((item) => item.close()));
  });

  it.each([
    ['full', fullEntry],
    ['transcription', transcriptionEntry],
  ] as const)('flags exactly the TrHtr and PyLaia recognition tools in the %s entry', async (_name, entry) => {
    const tools = await listTools(entry);
    const flagged = tools
      .filter((tool) => tool.description?.includes(NOTICE))
      .map((tool) => tool.name)
      .sort();
    expect(flagged).toEqual(RETIRING_TOOLS);

    for (const name of RETIRING_TOOLS) {
      const tool = tools.find((candidate) => candidate.name === name)!;
      expect(tool.title).toMatch(/\(Retirement Announced\)$/);
      expect(tool.description).toContain('document stored in a collection');
      expect(tool.description).toContain('prefer single-image Processing jobs in new automations');
    }
    expect(tools.filter((tool) => tool.description?.includes('docs.transkribus.org/compatibility'))).toEqual([]);
  });

  it('keeps the TrHtr and PyLaia inputs unchanged', async () => {
    const tools = await listTools(fullEntry);
    const inputs = Object.fromEntries(
      RETIRING_TOOLS.map((name) => {
        const schema = tools.find((tool) => tool.name === name)!.inputSchema;
        return [name, { properties: Object.keys(schema.properties ?? {}).sort(), required: [...(schema.required ?? [])].sort() }];
      }),
    );
    expect(inputs).toEqual({
      transkribus_recog_run_trhtr: {
        properties: [
          'allowConcurrentExecution', 'b2pBackend', 'collId', 'credits', 'doLinePolygonSimplification',
          'doNotDeleteWorkDir', 'id', 'modelId', 'modelName', 'pages', 'useExistingLinePolygons',
        ],
        required: ['collId', 'modelId'],
      },
      transkribus_pylaia_recognize: {
        properties: [
          'allowConcurrentExecution', 'b2pBackend', 'batchSize', 'clearLines', 'collId', 'credits',
          'doLinePolygonSimplification', 'doNotDeleteWorkDir', 'doStructures', 'doWordSeg', 'docId',
          'keepOriginalLinePolygons', 'languageModel', 'modelId', 'nBest', 'pages', 'printedLanguageModel',
          'printedModelId', 'useExistingLinePolygons', 'writeKwsIndex', 'writeLineConfScore', 'writeWordConfScores',
        ],
        required: ['collId', 'docId', 'modelId'],
      },
    });
  });
});
