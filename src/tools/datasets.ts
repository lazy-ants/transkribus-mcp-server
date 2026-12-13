import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { datasetGet } from '../services/metagrapho.js';
import { handleToolRequest } from '../helpers.js';
import { PathSegmentSchema, pathSeg } from '../schemas/common.js';

/**
 * Read-only tools for the Transkribus Dataset API (api-dataset.transkribus.org), a
 * separate service that shares the Processing API's OIDC bearer token. Its published
 * OpenAPI 1.0.0 documents no response schema for these routes, so every body is
 * returned unchanged.
 */

// The spec types both path IDs as strings, and model-connected datasets have
// non-numeric IDs (`model_<n>`), so an integer-only schema would reject real IDs.
// PathSegmentSchema rejects '', '.', '..', '/' and whitespace; pathSeg() encodes the rest.
const datasetPathId = (description: string) =>
  z.union([z.number().int().positive(), PathSegmentSchema]).describe(description);

const DatasetIdSchema = datasetPathId('Dataset ID exactly as the Dataset API returns it');
const DatasetVersionIdSchema = datasetPathId('Dataset version ID exactly as the Dataset API returns it');

type DatasetParams = { datasetId: number | string };
type DatasetVersionParams = DatasetParams & { datasetVersionId: number | string };

export function registerDatasetTools(server: McpServer): void {
  // 1. GET /v1/datasets
  server.registerTool(
    'transkribus_dataset_list',
    {
      title: 'List Datasets',
      description: "List the signed-in user's datasets from the Transkribus Dataset API, returned unchanged.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async () => datasetGet('/v1/datasets'))
  );

  // 2. GET /v1/datasets/{id}/versions
  server.registerTool(
    'transkribus_dataset_list_versions',
    {
      title: 'List Dataset Versions',
      description: 'List all versions of one dataset from the Transkribus Dataset API, returned unchanged.',
      inputSchema: z.object({ datasetId: DatasetIdSchema }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async ({ datasetId }: DatasetParams) =>
      datasetGet(`/v1/datasets/${pathSeg(datasetId)}/versions`)
    )
  );

  // 3. GET /v1/datasets/{id}/versions/{vid}/splits
  server.registerTool(
    'transkribus_dataset_get_splits',
    {
      title: 'Get Dataset Version Splits',
      description: 'Get the split statistics of one dataset version from the Transkribus Dataset API, returned unchanged.',
      inputSchema: z.object({ datasetId: DatasetIdSchema, datasetVersionId: DatasetVersionIdSchema }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async ({ datasetId, datasetVersionId }: DatasetVersionParams) =>
      datasetGet(`/v1/datasets/${pathSeg(datasetId)}/versions/${pathSeg(datasetVersionId)}/splits`)
    )
  );
}
