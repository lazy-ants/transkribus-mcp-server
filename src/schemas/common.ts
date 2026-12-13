import { z } from 'zod';

// MCP clients occasionally serialize numeric IDs as JSON strings. Coerce only
// integer-looking strings ("123", "-1"); anything else (booleans, "", "1.5",
// objects) falls through to the inner schema and is rejected normally.
// Strings outside JS safe-integer range pass through as-is so Zod rejects
// them instead of silently rounding (e.g. "9007199254740993" → 9007199254740992).
// Zod 4 models z.preprocess as a pipe whose input leg is tagged
// `optin: "optional"`. MCP `tools/list` runs JSON Schema emit in INPUT mode,
// so every intCoerce-wrapped required param ends up missing from `required[]`
// — clients omit the field at call time, server rejects, opaque failure.
// Fix: clear the `optin` markers on both surfaces the emitter consults.
// Asserted at construction time so a future Zod minor that renames these
// internals fails loudly instead of silently no-op'ing the fix.
//
// .optional() builds a separate ZodOptional wrapper with its own optin
// semantics, so `intCoerce(...).optional()` continues to be excluded from
// `required[]` as expected.
function clearOptinMarker(schema: z.ZodType): void {
  const def = (schema as { _def?: { in?: { _zod?: { optin?: unknown } } } })._def;
  const zod = (schema as { _zod?: { optin?: unknown } })._zod;
  if (def?.in?._zod?.optin !== 'optional' || zod?.optin !== 'optional') {
    throw new Error(
      'intCoerce: Zod 4 internals changed — _def.in._zod.optin / _zod.optin no longer ' +
      "marked 'optional' on z.preprocess output. Update intCoerce in src/schemas/common.ts " +
      'to clear the new marker, or required intCoerce fields will silently drop from MCP ' +
      'tools/list `required[]`.',
    );
  }
  def.in._zod.optin = undefined;
  zod.optin = undefined;
}

export const intCoerce = <T extends z.ZodNumber>(inner: T) => {
  const schema = z.preprocess(
    (v) => {
      if (typeof v !== 'string' || !/^-?\d+$/.test(v)) return v;
      const n = Number(v);
      return Number.isSafeInteger(n) ? n : v;
    },
    inner,
  );
  clearOptinMarker(schema);
  return schema;
};

export const CollIdSchema = intCoerce(z.number().int().positive()).describe('Collection ID');
export const DocIdSchema = intCoerce(z.number().int().positive()).describe('Document ID');
export const PageNrSchema = intCoerce(z.number().int().min(1)).describe('Page number');
export const ModelIdSchema = intCoerce(z.number().int().positive()).describe('Model/HTR ID');
export const IdSchema = intCoerce(z.number().int().positive()).describe('Resource ID');
export const TranscriptIdSchema = intCoerce(z.number().int().positive()).describe('Transcript ID');
export const UserIdSchema = intCoerce(z.number().int().positive()).describe('User ID');

// TrpServer's OpenAPI query arrays (form/explode) go out as repeated keys
// (`collId=12&collId=34`) through the shared client's paramsSerializer. Fields
// that took a single value before still accept one: a bare scalar is wrapped
// into a one-element array, and tools/list advertises only the array form.
export const wrapScalar = (v: unknown) => (v === undefined || Array.isArray(v) ? v : [v]);

export const queryList = <T extends z.ZodType>(item: T) => z.preprocess(wrapScalar, z.array(item));

// Encodes a single path segment for interpolation into a REST URL template
// (e.g. `/models/${pathSeg(type)}`). encodeURIComponent alone does NOT stop
// path traversal: it never escapes '.', so pathSeg('..') === '..' — and
// every call site here supplies its own literal '/' around the segment, so
// a raw '..' still normalizes up a directory. This function only guards
// against '? # % <space>'-class characters; PathSegmentSchema below is the
// layer that rejects '', '.', and '..' before a URL is ever built. Both
// layers are required — see gotcha_path_segment_user_input_url_interpolation.md.
export function pathSeg(v: number | string): string {
  return encodeURIComponent(String(v));
}

// Schema-layer guard for any field that gets interpolated as a bare path
// segment. Rejects '/' and whitespace (can't smuggle an extra path
// component or break the URL), and explicitly rejects '', '.', '..' since
// none of those are caught by the regex alone and pathSeg() does not
// escape '.'.
export const PathSegmentSchema = z
  .string()
  .regex(/^[^/\s]+$/u, 'Must not contain "/" or whitespace')
  .refine((v) => v !== '.' && v !== '..', { message: 'Must not be "." or ".."' });

export const PaginationParams = {
  index: intCoerce(z.number().int().min(0)).optional().describe('Start index (0-based)'),
  nValues: intCoerce(z.number().int()).optional().describe('Number of results (-1 for all)'),
  sortColumn: z.string().optional().describe('Column to sort by'),
  sortDirection: z.string().optional().describe('Sort direction: asc or desc'),
};

// Pagination fields for the tools that ship a wire default for index/nValues.
//
// `.prefault()`, not `.default()`: zod 4 builds `intCoerce` as a z.preprocess
// pipe, and JSON Schema emit in INPUT mode — the mode MCP `tools/list` uses —
// renders such a pipe from its input leg and drops a `default` attached to any
// outer wrapper. Measured on zod 4.4.3: `intCoerce(...).optional().default(0)`
// advertises no default at all. `.prefault()` substitutes the value on the input
// side, so it survives the emit and the field still stays out of `required[]`.
// Getting this wrong removes 34 advertised defaults from tools/list with no
// other symptom — the same class of quiet degradation as the `optin` marker
// cleared above, and guarded by a test in src/tests/common.test.ts.
export const paginationIndex = (defaultValue: number) =>
  intCoerce(z.number().int().min(0)).prefault(defaultValue).describe('Start index (0-based)');

export const paginationNValues = (defaultValue: number) =>
  intCoerce(z.number().int()).prefault(defaultValue).describe('Number of results (-1 for all)');

export const paginationWithDefaults = (defaults: { index: number; nValues: number }) => ({
  index: paginationIndex(defaults.index),
  nValues: paginationNValues(defaults.nValues),
  sortColumn: PaginationParams.sortColumn,
  sortDirection: PaginationParams.sortDirection,
});
