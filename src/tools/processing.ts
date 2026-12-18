import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  describeProcessingJob,
  getProcessingBackend,
  metagraphoLongpoll,
  metagraphoRequest,
  metagraphoRequestText,
  metagraphoResultZip,
  type ProcessingJob,
  type ProcessingStatusQuery,
} from '../services/metagrapho.js';
import { handleTextToolRequest, handleToolRequest } from '../helpers.js';
import { intCoerce } from '../schemas/common.js';

/**
 * Tools for the Transkribus Metagrapho ("Processing") API — a separate service
 * from the legacy TrpServer REST API. v1 is the default; v2 follows the published
 * Developer Platform staging contract at api-staging.transkribus.org/v2/openapi.json.
 */

// The inner union gives tools/list a typed input before coercion. The final
// numeric schema still rejects unsafe or nonpositive IDs.
const NumericProcessIdSchema = z.union([
  z.number().int().positive(),
  z.string().regex(/^-?\d+$/),
]).pipe(intCoerce(z.number().int().positive()) as z.ZodType<number, number | string>);
const ProcessIdSchema = z
  .union([NumericProcessIdSchema, z.string().uuid()])
  .describe('Numeric process ID or UUID returned by the job');
type ProcessParams = { processId: number | string };

const LineDetectionObjectSchema = z
  .object({
    modelId: intCoerce(z.number().int().positive())
      .optional()
      .describe('Line detection model ID. Ignored when regions and lines are supplied.'),
    minimalBaselineLength: intCoerce(z.number().int())
      .optional()
      .describe('Detected baselines shorter than this are dropped'),
    baselineAccuracyThreshold: intCoerce(z.number().int().min(0).max(255))
      .optional()
      .describe('Binarization threshold for the baseline mask, 0-255. Higher is stricter.'),
    maxDistForMerging: intCoerce(z.number().int())
      .optional()
      .describe('Maximum distance between two baselines for them to be merged'),
    numTextRegions: z
      .number()
      .optional()
      .describe('Regions to build from detected lines: one -1, few 1.6, medium 1.0, many 0.4'),
  })
  .describe('Layout analysis settings. Omit to use the service defaults.');

// z.object drops unknown keys silently. For a setting the API has withdrawn, that
// would submit a paid job without the layout the caller asked for, so it is an error.
const LineDetectionSchema = z.preprocess((value, ctx) => {
  if (typeof value === 'object' && value !== null && 'textRegionClusteringType' in value) {
    ctx.addIssue({
      code: 'custom',
      message: 'The Transkribus API no longer supports textRegionClusteringType; remove it',
    });
  }
  return value;
}, LineDetectionObjectSchema);

const TextRecognitionSchema = z
  .object({
    htrId: intCoerce(z.number().int().positive()).describe(
      'ID of the Transkribus HTR model to apply'
    ),
    // The OpenAPI document marks this required, but the vendor's own documented
    // request omits it and the enum holds a single value. Requiring it here
    // would reject calls the service itself accepts.
    languageModel: z
      .enum(['built-in'])
      .optional()
      .describe('Enable the built-in language model when generating the transcription'),
  })
  .describe('Text recognition settings');

// The base64 string length of the documented 20 MB image limit. Enforcing it (and
// the base64 alphabet) here rather than letting the upload fail upstream matters
// more than usual for this client: `metagraphoError` deliberately discards the
// server's wording, so an oversized or malformed payload would otherwise cost a
// full upload and come back as a bare "HTTP 400" with nothing to act on.
const MAX_BASE64_LENGTH = 27962027;

const Base64Schema = z
  .string()
  .min(1)
  // Whitespace is allowed because MIME-wrapped base64 arrives with line breaks;
  // padding is only ever trailing.
  .regex(
    /^(?:data:[^,]*;base64,)?[A-Za-z0-9+/\s]+={0,2}$/,
    'Must be base64-encoded image data, with or without a data: URI prefix'
  )
  // The limit is on the image, so a data: URI prefix (up to the comma, which is
  // not in the base64 alphabet) does not count towards it.
  .refine(
    (value) => value.length - (value.indexOf(',') + 1) <= MAX_BASE64_LENGTH,
    'Image data must be at most 20 MB'
  )
  .describe(
    'Base64-encoded image data, with or without a data: URI prefix ' +
    '(JPEG, PNG, TIFF, BMP or JPEG 2000, up to 20 MB)'
  );

// The API models the image as `maxProperties: 1` — exactly one source. A
// `.refine` would enforce that at runtime but is invisible to
// `z.toJSONSchema`, so `tools/list` would advertise both fields as optional and
// a client that synthesizes or pre-validates arguments from the published schema
// would happily produce a call that can only fail. A union publishes the
// constraint instead: it emits `anyOf` with each branch requiring its own field
// and forbidding the other.
const ImageSchema = z
  .union([
    z.object({
      imageUrl: z.string().url().describe(
        'URL of a publicly reachable image file. The API still accepts it, but the ' +
        'Transkribus documentation no longer lists it.'
      ),
      base64: z.never().optional(),
    }),
    z.object({
      base64: Base64Schema,
      imageUrl: z.never().optional(),
    }),
  ])
  .describe('The image to process: exactly one of imageUrl or base64');

const ResultContentSchema = z
  .enum(['full'])
  .optional()
  .describe(
    'full returns content as lossless page-full/1 JSON: tables and cells, non-text and nested regions, ' +
    'region types, confidence values, reading order and page metadata. Omit for the standard content.'
  );

export function registerProcessingTools(server: McpServer): void {
  // Both backends offer the same tools. Only the v2 contract documents how long
  // results are kept, so only the v2 descriptions state it.
  const v2 = getProcessingBackend() === 'v2';
  // 1. POST /processes
  server.registerTool(
    'transkribus_processing_submit_image',
    {
      title: 'Submit Image for Processing',
      description:
        'Submit a single image to the Transkribus Processing API for text recognition and ' +
        'get back a process ID. Supply exactly one of imageUrl or base64 (JPEG, PNG, TIFF, BMP or JPEG 2000, up to 20 MB).',
      inputSchema: z.object({
        config: z
          .object({
            textRecognition: TextRecognitionSchema,
            lineDetection: LineDetectionSchema.optional(),
          })
          .describe('How the image should be processed'),
        image: ImageSchema,
        content: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            'Existing regions and lines, or a page-full/1 result of an earlier job on the same image ' +
            '(at most 5 MB, 4000 regions, 2500 cells per table; negative coordinates are refused). ' +
            'When lines are supplied, line detection is skipped.'
          ),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    handleToolRequest(async (params) =>
      describeProcessingJob(await metagraphoRequest<ProcessingJob>('POST', '/processes', params))
    )
  );

  // 2. GET /processes/{processId}
  server.registerTool(
    'transkribus_processing_get_status',
    {
      title: 'Get Processing Status',
      description:
        'Get the status of a Processing API job, including the recognised text once it has ' +
        'finished. Status is CREATED, WAITING, RUNNING, FINISHED, FAILED or CANCELLED; ' +
        (v2 ? 'results are kept for 24 hours after completion, and ' : '') +
        'links are indexed by rel.',
      inputSchema: z.object({ processId: ProcessIdSchema, content: ResultContentSchema }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async ({ processId, content }: ProcessParams & ProcessingStatusQuery) =>
      describeProcessingJob(
        await metagraphoRequest<ProcessingJob>('GET', `/processes/${processId}`, undefined, { content })
      )
    )
  );

  // 3. GET /processes/{processId}/page
  server.registerTool(
    'transkribus_processing_get_page_xml',
    {
      title: 'Get Processing Result as PAGE XML',
      description:
        'Get a finished Processing API result as PAGE XML (version 2013-07-15). ' +
        'Returns 404 while the job is still running.',
      inputSchema: z.object({ processId: ProcessIdSchema }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleTextToolRequest(async ({ processId }: ProcessParams) =>
      metagraphoRequestText(`/processes/${processId}/page`)
    )
  );

  // 4. GET /processes/{processId}/alto
  server.registerTool(
    'transkribus_processing_get_alto_xml',
    {
      title: 'Get Processing Result as ALTO XML',
      description:
        'Get a finished Processing API result as ALTO v4 XML. ' +
        'Returns 404 while the job is still running.',
      inputSchema: z.object({ processId: ProcessIdSchema }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleTextToolRequest(async ({ processId }: ProcessParams) =>
      metagraphoRequestText(`/processes/${processId}/alto`)
    )
  );

  // 5. GET /processes/longpoll/{processId}
  server.registerTool(
    'transkribus_processing_longpoll',
    {
      title: 'Longpoll Processing Status',
      description:
        `Wait for a ${v2 ? 'v2 ' : ''}job status observation for up to 45 seconds, with an optional polling interval in milliseconds. ` +
        'Returns terminal state and links by rel, or timedOut with unknown terminal state on HTTP 408 or the local deadline' +
        (v2 ? '; results are retained for 24 hours after completion.' : '.'),
      inputSchema: z.object({
        processId: ProcessIdSchema,
        interval: intCoerce(z.number().int().min(-2147483648).max(2147483647))
          .optional().describe('Server polling interval in milliseconds (int32)'),
        content: ResultContentSchema,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async ({ processId, ...query }: ProcessParams & ProcessingStatusQuery & { interval?: number }) =>
      metagraphoLongpoll(processId, query)
    )
  );

  // 6. GET /processes/{processId}/result
  server.registerTool(
    'transkribus_processing_get_result_zip',
    {
      title: 'Get Processing Result ZIP',
      description:
        `Download a finished ${v2 ? 'v2 ' : ''}job result as a ZIP, up to 20 MiB, returned as base64 data with filename and MIME type. ` +
        (v2 ? 'Results are retained for 24 hours after completion; unavailable' : 'Unavailable') +
        ' results return HTTP 404.',
      inputSchema: z.object({ processId: ProcessIdSchema }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async ({ processId }: ProcessParams) => metagraphoResultZip(processId))
  );
}
