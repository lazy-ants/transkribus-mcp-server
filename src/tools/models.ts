import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { transkribusRequest } from '../services/transkribus.js';
import { handleToolRequest } from '../helpers.js';
import {
  CollIdSchema,
  ModelIdSchema,
  IdSchema,
  PaginationParams,
  intCoerce,
  paginationIndex,
  paginationNValues,
  PathSegmentSchema,
  pathSeg,
} from '../schemas/common.js';

// GET /models/{type} declares its list filters as OpenAPI query arrays, sent as
// repeated keys (`isoLanguages=de&isoLanguages=en`). These fields took a single
// value before, so a bare scalar is still accepted and wrapped into a
// one-element array; tools/list advertises only the array form.
const wrapScalar = (v: unknown) => (v === undefined || Array.isArray(v) ? v : [v]);

const stringList = () => z.preprocess(wrapScalar, z.array(z.string()));

const intList = () => z.preprocess(wrapScalar, z.array(intCoerce(z.number().int())));

// releaseLevel used to be an integer and is now a string array, so an old
// integer is sent as its string form — the wire value stays `releaseLevel=1`.
const releaseLevelList = () =>
  z.preprocess(
    (v) => wrapScalar(typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : v),
    z.array(z.string()),
  );

export function registerModelTools(server: McpServer): void {
  // 1. POST /models/
  server.registerTool(
    'transkribus_model_update',
    {
      title: 'Update Model',
      description: 'Update a model by posting updated model data.',
      inputSchema: z.object({
        body: z.record(z.string(), z.unknown()).describe('Model data to update'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { body } = params;
      return transkribusRequest('POST', '/models/', body);
    })
  );

  // 2. GET /models/list
  server.registerTool(
    'transkribus_model_list',
    {
      title: 'List Models',
      description: 'List available models with optional pagination and filtering.',
      inputSchema: z.object({
        ...PaginationParams,
        userid: intCoerce(z.number().int()).optional().describe('Filter by user ID'),
        type: z.string().optional().describe('Filter by model type'),
        prov: z.string().optional().describe('Filter by model provider'),
        collId: intCoerce(z.number().int()).optional().describe('Filter by collection ID'),
        filter: z.string().optional().describe('Filter string'),
        releaseLevel: intCoerce(z.number().int()).optional().describe('Filter by release level'),
        onlyActive: z.boolean().optional().describe('Only return active models (default true)'),
        all: z.boolean().optional().describe('Return all models including inactive (default false)'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      return transkribusRequest('GET', '/models/list', undefined, params);
    })
  );

  // 3. GET /models/{modelId}
  server.registerTool(
    'transkribus_model_get',
    {
      title: 'Get Model',
      description: 'Get details of a model by its ID.',
      inputSchema: z.object({
        modelId: ModelIdSchema,
        collId: intCoerce(z.number().int()).optional().describe('Filter by collection ID'),
        userid: intCoerce(z.number().int()).optional().describe('Filter by user ID'),
        filter: z.string().optional().describe('Filter string'),
        releaseLevel: intCoerce(z.number().int()).optional().describe('Filter by release level'),
        prov: z.string().optional().describe('Filter by provider'),
        centuries: z.string().optional().describe('Filter by centuries'),
        isoLanguages: z.string().optional().describe('Filter by ISO languages'),
        scriptTypes: z.string().optional().describe('Filter by script types'),
        creator: z.string().optional().describe('Filter by creator'),
        publisher: z.string().optional().describe('Filter by publisher'),
        docType: z.string().optional().describe('Filter by document type'),
        featured: z.boolean().optional().describe('Filter featured models'),
        application: z.string().optional().describe('Filter by application'),
        slug: z.string().optional().describe('Filter by slug'),
        labels: z.string().optional().describe('Filter by labels'),
        facetLimit: intCoerce(z.number().int()).prefault(10).describe('Facet limit'),
        minFacetCount: intCoerce(z.number().int()).prefault(2).describe('Minimum facet count'),
        index: paginationIndex(0),
        nValues: paginationNValues(-1),
        sortColumn: z.string().optional().describe('Column to sort by'),
        sortDirection: z.string().optional().describe('Sort direction (asc/desc)'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { modelId, ...query } = params;
      return transkribusRequest('GET', `/models/${modelId}`, undefined, query);
    })
  );

  // 4. DELETE /models/{modelId}
  server.registerTool(
    'transkribus_model_delete',
    {
      title: 'Delete Model',
      description: 'Delete a model by its ID.',
      inputSchema: z.object({
        modelId: ModelIdSchema,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { modelId } = params;
      return transkribusRequest('DELETE', `/models/${modelId}`);
    })
  );

  // 5. GET /models/{type}
  server.registerTool(
    'transkribus_model_get_by_type',
    {
      title: 'Get Models by Type',
      description: 'Get models filtered by type with optional query parameters.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout, smartextract or all'),
        collId: intCoerce(z.number().int()).optional().describe('Filter by collection ID'),
        userid: intCoerce(z.number().int()).optional().describe('Filter by user ID'),
        filter: z.string().optional().describe('Filter string'),
        releaseLevel: releaseLevelList().optional().describe('Filter by one or more release levels'),
        dataSetReleaseLevel: stringList().optional().describe('Filter by one or more dataset release levels'),
        prov: z.string().optional().describe('Filter by provider'),
        centuries: intList().optional().describe('Filter by one or more centuries (e.g. [17, 18])'),
        isoLanguages: stringList().optional().describe('Filter by one or more ISO language codes'),
        scriptTypes: stringList().optional().describe('Filter by one or more script types'),
        creator: z.string().optional().describe('Filter by creator'),
        publisher: z.string().optional().describe('Filter by publisher'),
        docType: z.string().optional().describe('Filter by document type'),
        featured: z.boolean().optional().describe('Filter featured models'),
        application: z.string().optional().describe('Filter by application'),
        slug: z.string().optional().describe('Filter by slug'),
        labels: stringList().optional().describe('Filter by one or more labels'),
        datasetId: intCoerce(z.number().int().positive()).optional().describe('Filter by dataset ID'),
        datasetVersionId: intCoerce(z.number().int().positive()).optional().describe('Filter by dataset version ID'),
        minNrOfTrainGtPages: intCoerce(z.number().int().min(0)).optional()
          .describe('Minimum number of ground-truth training pages'),
        minNrOfValidationGtPages: intCoerce(z.number().int().min(0)).optional()
          .describe('Minimum number of ground-truth validation pages'),
        facetLimit: intCoerce(z.number().int().min(10).max(500)).prefault(10).describe('Facet limit (10-500)'),
        minFacetCount: intCoerce(z.number().int().min(1).max(10)).prefault(2).describe('Minimum facet count (1-10)'),
        ...PaginationParams,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, ...rest } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}`, undefined, rest);
    })
  );

  // 6. GET /models/{type}/{id}
  server.registerTool(
    'transkribus_model_get_details',
    {
      title: 'Get Model Details',
      description: 'Get detailed information about a model by type and ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}`);
    })
  );

  // 7. POST /models/{type}/{id}
  server.registerTool(
    'transkribus_model_update_by_type',
    {
      title: 'Update Model by Type',
      description: 'Update a model by its type and ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
        body: z.record(z.string(), z.unknown()).describe('Model update data'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id, body } = params;
      return transkribusRequest('POST', `/models/${pathSeg(type)}/${id}`, body);
    })
  );

  // 8. DELETE /models/{type}/{id}
  server.registerTool(
    'transkribus_model_delete_by_type',
    {
      title: 'Delete Model by Type',
      description: 'Delete a model by its type and ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id } = params;
      return transkribusRequest('DELETE', `/models/${pathSeg(type)}/${id}`);
    })
  );

  // 9. GET /models/{type}/{id}/collections
  server.registerTool(
    'transkribus_model_list_collections',
    {
      title: 'List Model Collections',
      description: 'List collections associated with a model by type and ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/collections`);
    })
  );

  // 10. GET /models/{type}/{id}/fieldParams
  server.registerTool(
    'transkribus_model_get_field_params',
    {
      title: 'Get Model Field Parameters',
      description: 'Get the field parameters for a model by type and ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/fieldParams`);
    })
  );

  // 11. GET /models/{type}/{id}/trainData
  server.registerTool(
    'transkribus_model_get_train_data',
    {
      title: 'Get Model Training Data',
      description: 'Get the training data for a model by type and ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
        index: intCoerce(z.number().int()).optional().describe('Start index (0-based)'),
        nValues: intCoerce(z.number().int()).optional().describe('Number of values to return'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id, ...query } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/trainData`, undefined, query);
    })
  );

  // 12. GET /models/{type}/{id}/trainData/docs
  server.registerTool(
    'transkribus_model_get_train_data_docs',
    {
      title: 'Get Training Data Documents',
      description: 'Get the documents used as training data for a model.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
        index: paginationIndex(0),
        nValues: paginationNValues(-1),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id, ...query } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/trainData/docs`, undefined, query);
    })
  );

  // 13. GET /models/{type}/{id}/trainData/stats
  server.registerTool(
    'transkribus_model_get_train_data_stats',
    {
      title: 'Get Training Data Statistics',
      description: 'Get statistics about the training data for a model.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/trainData/stats`);
    })
  );

  // 14. GET /models/{type}/{id}/validationData
  server.registerTool(
    'transkribus_model_get_validation_data',
    {
      title: 'Get Validation Data',
      description: 'Get the validation data for a model by type and ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
        index: paginationIndex(0),
        nValues: paginationNValues(-1),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id, ...query } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/validationData`, undefined, query);
    })
  );

  // 15. GET /models/{type}/{id}/validationData/docs
  server.registerTool(
    'transkribus_model_get_validation_data_docs',
    {
      title: 'Get Validation Data Documents',
      description: 'Get the documents used as validation data for a model.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
        index: paginationIndex(0),
        nValues: paginationNValues(-1),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id, ...query } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/validationData/docs`, undefined, query);
    })
  );

  // 16. GET /models/{type}/{id}/validationData/stats
  server.registerTool(
    'transkribus_model_get_validation_data_stats',
    {
      title: 'Get Validation Data Statistics',
      description: 'Get statistics about the validation data for a model.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        id: IdSchema,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, id } = params;
      return transkribusRequest('GET', `/models/${pathSeg(type)}/${id}/validationData/stats`);
    })
  );

  // 17. POST /models/{type}/{modelId}/collections
  server.registerTool(
    'transkribus_model_add_collection',
    {
      title: 'Add Collection to Model',
      description: 'Add a collection to a model by type and model ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        modelId: ModelIdSchema,
        collId: CollIdSchema.describe('Collection ID to add'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, modelId, collId } = params;
      // The body is a TrpCollection, whose collection field is colId (not collId).
      return transkribusRequest('POST', `/models/${pathSeg(type)}/${modelId}/collections`, { colId: collId });
    })
  );

  // 18. DELETE /models/{type}/{modelId}/collections/{collId}
  server.registerTool(
    'transkribus_model_remove_collection',
    {
      title: 'Remove Collection from Model',
      description: 'Remove a collection from a model by type, model ID, and collection ID.',
      inputSchema: z.object({
        type: PathSegmentSchema.describe('Model family: text, layout or smartextract'),
        modelId: ModelIdSchema,
        collId: CollIdSchema,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { type, modelId, collId } = params;
      return transkribusRequest('DELETE', `/models/${pathSeg(type)}/${modelId}/collections/${collId}`);
    })
  );
}
