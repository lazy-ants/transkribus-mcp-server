import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAuthTools } from '../tools/auth.js';
import { registerCollectionCoreTools } from '../tools/collections-core.js';
import { registerCollectionDocumentTools } from '../tools/collections-documents.js';
import { registerCollectionPageTools } from '../tools/collections-pages.js';
import { registerCollectionUserTools } from '../tools/collections-users.js';
import { registerCollectionCrowdTools } from '../tools/collections-crowd.js';
import { registerCollectionEditDeclTools } from '../tools/collections-editdecl.js';
import { registerCollectionCreditTools } from '../tools/collections-credits.js';
import { registerCollectionStatsTools } from '../tools/collections-stats.js';
import { registerCollectionLabelTools } from '../tools/collections-labels.js';
import { registerCollectionActivityTools } from '../tools/collections-activity.js';
import { registerCollectionTagTools } from '../tools/collections-tags.js';
import { registerRecognitionTools } from '../tools/recognition.js';
import { registerModelTools } from '../tools/models.js';
import { registerDatasetTools } from '../tools/datasets.js';
import { registerSearchTools } from '../tools/search.js';
import { registerJobTools } from '../tools/jobs.js';
import { registerCreditTools } from '../tools/credits.js';
import { registerUserTools } from '../tools/user.js';
import { registerUploadTools } from '../tools/uploads.js';
import { registerLabelTools } from '../tools/labels.js';
import { registerLayoutAnalysisTools } from '../tools/layout-analysis.js';
import { registerKwsTools } from '../tools/kws.js';
import { registerCrowdsourcingTools } from '../tools/crowdsourcing.js';
import { registerElearningTools } from '../tools/elearning.js';
import { registerPylaiaTools } from '../tools/pylaia.js';
import { registerP2palaTools } from '../tools/p2pala.js';
import { registerDuTools } from '../tools/du.js';
import { registerAdminTools } from '../tools/admin.js';
import { registerFileTools } from '../tools/files.js';
import { registerSystemTools } from '../tools/system.js';
import { registerRootTools } from '../tools/root.js';
import { registerActionTools } from '../tools/actions.js';
import { registerProcessingTools } from '../tools/processing.js';
// The entry-point tests below consume the SAME arrays src/index.ts and the
// src/entry-*.ts binaries do, so dropping a module from a shipped entry point
// now turns its test red. The per-module tests keep their direct imports above.
import {
  registerAll,
  fullEntry,
  collectionsEntry,
  transcriptionEntry,
  modelsEntry,
  searchEntry,
  jobsEntry,
  usersEntry,
  adminEntry,
  processingEntry,
} from '../entries.js';

function freshServer(): McpServer {
  return new McpServer({ name: 'test', version: '0.0.0' });
}

function toolCount(server: McpServer): number {
  return Object.keys((server as any)._registeredTools).length;
}

describe('Transkribus MCP Server — smoke tests', () => {
  beforeEach(() => vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', 'v1'));
  afterEach(() => vi.unstubAllEnvs());
  it('registers 282 tools for the full server', () => {
    const server = freshServer();
    registerAll(server, fullEntry);
    // 5 auth + 114 collections + 40 recognition/training + 13 models + 3 datasets
    // + 10 search/KWS + 14 jobs/actions + 24 users/crowd/eLearning + 53 admin/system
    // + 6 processing (Metagrapho)
    expect(toolCount(server)).toBe(282);
  });

  it('registers 5 auth tools', () => {
    const server = freshServer();
    registerAuthTools(server);
    expect(toolCount(server)).toBe(5);
  });

  it('registers 114 collection tools', () => {
    const server = freshServer();
    registerCollectionCoreTools(server);
    registerCollectionDocumentTools(server);
    registerCollectionPageTools(server);
    registerCollectionUserTools(server);
    registerCollectionCrowdTools(server);
    registerCollectionEditDeclTools(server);
    registerCollectionCreditTools(server);
    registerCollectionStatsTools(server);
    registerCollectionLabelTools(server);
    registerCollectionActivityTools(server);
    registerCollectionTagTools(server);
    expect(toolCount(server)).toBe(114);
  });

  it('registers 31 recognition tools', () => {
    const server = freshServer();
    registerRecognitionTools(server);
    expect(toolCount(server)).toBe(31);
  });

  it('registers 13 model tools', () => {
    const server = freshServer();
    registerModelTools(server);
    expect(toolCount(server)).toBe(13);
  });

  it('registers 3 dataset tools', () => {
    const server = freshServer();
    registerDatasetTools(server);
    expect(toolCount(server)).toBe(3);
  });

  it('registers 5 search tools', () => {
    const server = freshServer();
    registerSearchTools(server);
    expect(toolCount(server)).toBe(5);
  });

  it('registers 5 kws tools', () => {
    const server = freshServer();
    registerKwsTools(server);
    expect(toolCount(server)).toBe(5);
  });

  it('registers 11 job tools', () => {
    const server = freshServer();
    registerJobTools(server);
    expect(toolCount(server)).toBe(11);
  });

  it('registers 3 action tools', () => {
    const server = freshServer();
    registerActionTools(server);
    expect(toolCount(server)).toBe(3);
  });

  it('registers 12 credit tools', () => {
    const server = freshServer();
    registerCreditTools(server);
    expect(toolCount(server)).toBe(12);
  });

  it('registers 15 user tools', () => {
    const server = freshServer();
    registerUserTools(server);
    expect(toolCount(server)).toBe(15);
  });

  it('registers 11 upload tools', () => {
    const server = freshServer();
    registerUploadTools(server);
    expect(toolCount(server)).toBe(11);
  });

  it('registers 13 label tools', () => {
    const server = freshServer();
    registerLabelTools(server);
    expect(toolCount(server)).toBe(13);
  });

  it('registers 5 layout analysis tools', () => {
    const server = freshServer();
    registerLayoutAnalysisTools(server);
    expect(toolCount(server)).toBe(5);
  });

  it('registers 5 crowdsourcing tools', () => {
    const server = freshServer();
    registerCrowdsourcingTools(server);
    expect(toolCount(server)).toBe(5);
  });

  it('registers 4 elearning tools', () => {
    const server = freshServer();
    registerElearningTools(server);
    expect(toolCount(server)).toBe(4);
  });

  it('registers 2 pylaia tools', () => {
    const server = freshServer();
    registerPylaiaTools(server);
    expect(toolCount(server)).toBe(2);
  });

  it('registers 1 p2pala tool', () => {
    const server = freshServer();
    registerP2palaTools(server);
    expect(toolCount(server)).toBe(1);
  });

  it('registers 1 du tool', () => {
    const server = freshServer();
    registerDuTools(server);
    expect(toolCount(server)).toBe(1);
  });

  it('registers 5 admin tools', () => {
    const server = freshServer();
    registerAdminTools(server);
    expect(toolCount(server)).toBe(5);
  });

  it('registers 3 file tools', () => {
    const server = freshServer();
    registerFileTools(server);
    expect(toolCount(server)).toBe(3);
  });

  it('registers 2 system tools', () => {
    const server = freshServer();
    registerSystemTools(server);
    expect(toolCount(server)).toBe(2);
  });

  it('registers 7 root tools', () => {
    const server = freshServer();
    registerRootTools(server);
    expect(toolCount(server)).toBe(7);
  });

  // Entry point tests — these run the exact composition each split binary ships.
  it('registers 119 tools for collections entry point', () => {
    const server = freshServer();
    registerAll(server, collectionsEntry);
    expect(toolCount(server)).toBe(119); // 5 auth + 114 collections
  });

  it('registers 45 tools for transcription entry point', () => {
    const server = freshServer();
    registerAll(server, transcriptionEntry);
    expect(toolCount(server)).toBe(45); // 5 + 31 + 5 + 2 + 1 + 1
  });

  it('registers 21 tools for models entry point', () => {
    const server = freshServer();
    registerAll(server, modelsEntry);
    expect(toolCount(server)).toBe(21); // 5 + 13 + 3
  });

  it('registers 15 tools for search entry point', () => {
    const server = freshServer();
    registerAll(server, searchEntry);
    expect(toolCount(server)).toBe(15); // 5 + 5 + 5
  });

  it('registers 19 tools for jobs entry point', () => {
    const server = freshServer();
    registerAll(server, jobsEntry);
    expect(toolCount(server)).toBe(19); // 5 + 11 + 3
  });

  it('registers 29 tools for users entry point', () => {
    const server = freshServer();
    registerAll(server, usersEntry);
    expect(toolCount(server)).toBe(29); // 5 + 15 + 5 + 4
  });

  it('registers 58 tools for admin entry point', () => {
    const server = freshServer();
    registerAll(server, adminEntry);
    expect(toolCount(server)).toBe(58); // 5 + 5 + 12 + 11 + 13 + 3 + 2 + 7
  });

  it('registers 6 processing tools', () => {
    const server = freshServer();
    registerProcessingTools(server);
    expect(toolCount(server)).toBe(6);
  });

  it('registers 6 tools for the processing entry point', () => {
    const server = freshServer();
    registerAll(server, processingEntry);
    // No auth tools: this API uses OIDC bearer tokens, not the legacy
    // JSESSIONID session those tools manage.
    expect(toolCount(server)).toBe(6);
  });

  it('registers the same 282 full-server and 6 processing-entry tools with v2 selected', () => {
    vi.stubEnv('TRANSKRIBUS_PROCESSING_BACKEND', 'v2');
    const fullServer = freshServer();
    registerAll(fullServer, fullEntry);
    expect(toolCount(fullServer)).toBe(282);
    const processingServer = freshServer();
    registerAll(processingServer, processingEntry);
    expect(toolCount(processingServer)).toBe(6);
  });
});
