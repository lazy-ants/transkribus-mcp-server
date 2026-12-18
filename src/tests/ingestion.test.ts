import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/**
 * Wire-format guard for issues #28 (ingestion) and #136 (saving a transcript).
 *
 * Every one of these tools used to send a JSON body to an endpoint that reads
 * a query param, a multipart part, an XML document or a CSV document — so the
 * assertions here are about what actually leaves the process, not about what
 * the handler intended.
 *
 * GOTCHA: this suite must NOT replace axios's adapter. The multipart boundary
 * is generated inside the real http adapter, so a stubbed adapter would let a
 * boundary-less (i.e. broken) request pass the very assertion meant to catch
 * it. Instead a real HTTP server is started and the API base URL is pointed at
 * it, leaving axios entirely intact. The server has to exist before
 * `constants.js` is first imported, which is why it is created inside the mock
 * factory — those run before the module under test loads.
 */

type Captured = {
  method: string;
  url: string;
  contentType: string | undefined;
  body: Buffer;
};

const rig = vi.hoisted(() => ({
  port: 0,
  server: null as import('node:http').Server | null,
  requests: [] as Captured[],
  respondWith: '{"uploadId":42}',
}));

vi.mock('../constants.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../constants.js')>();
  const http = await import('node:http');

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      rig.requests.push({
        method: req.method ?? '',
        url: req.url ?? '',
        contentType: req.headers['content-type'],
        body: Buffer.concat(chunks),
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(rig.respondWith);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  rig.server = server;
  rig.port = (server.address() as import('node:net').AddressInfo).port;

  return { ...actual, TRANSKRIBUS_API_BASE: `http://127.0.0.1:${rig.port}/rest` };
});

const { registerUploadTools, buildUploadDescriptor } = await import('../tools/uploads.js');
const { registerCollectionCoreTools } = await import('../tools/collections-core.js');
const { registerCollectionPageTools } = await import('../tools/collections-pages.js');
const { registerRecognitionTools } = await import('../tools/recognition.js');
const { collectionsEntry, fullEntry, registerAll } = await import('../entries.js');

type ToolHandler = (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: unknown }>;
type RegisteredTools = Record<string, { inputSchema?: z.ZodTypeAny; handler: ToolHandler }>;

function toolsOf(register: (s: McpServer) => void): RegisteredTools {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  register(server);
  return (server as unknown as { _registeredTools: RegisteredTools })._registeredTools;
}

const uploadTools = toolsOf(registerUploadTools);
const collectionTools = toolsOf(registerCollectionCoreTools);
const pageTools = toolsOf(registerCollectionPageTools);
const recognitionTools = toolsOf(registerRecognitionTools);

/** Invoke a tool's handler and fail loudly if it returned an MCP error result —
 *  `handleToolRequest` swallows throws into `{ isError: true }`, so a silent
 *  failure would otherwise look like a passing wire assertion. */
async function call(tools: RegisteredTools, name: string, args: Record<string, unknown>): Promise<void> {
  const tool = tools[name];
  expect(tool, `tool ${name} is not registered`).toBeDefined();
  const result = await tool.handler(args);
  expect(result.isError, `tool ${name} returned an error: ${JSON.stringify(result.content)}`).toBeFalsy();
}

function lastRequest(): Captured {
  const req = rig.requests.at(-1);
  expect(req, 'no request reached the test server').toBeDefined();
  return req as Captured;
}

function requiredOf(tools: RegisteredTools, name: string): string[] {
  const schema = z.toJSONSchema(tools[name].inputSchema!, { io: 'input' }) as { required?: string[] };
  return schema.required ?? [];
}

type Part = { name: string; filename?: string; contentType?: string; body: Buffer };

/** Split a captured multipart body into its parts, using the boundary from the
 *  request's own Content-Type, so a part's bytes can be compared exactly rather
 *  than found by a substring search over the whole body. */
function multipartParts(req: Captured): Part[] {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/.exec(req.contentType ?? '');
  expect(match, 'the multipart Content-Type carries no boundary').not.toBeNull();
  const delimiter = Buffer.from(`--${match![1] ?? match![2]}`, 'latin1');
  const parts: Part[] = [];
  let start = req.body.indexOf(delimiter);
  expect(start, 'the body contains no boundary delimiter').not.toBe(-1);
  // The closing delimiter is the boundary followed by "--".
  while (req.body.subarray(start + delimiter.length, start + delimiter.length + 2).toString('latin1') !== '--') {
    const next = req.body.indexOf(delimiter, start + delimiter.length);
    expect(next, 'a multipart part is not terminated').not.toBe(-1);
    // A part runs from the CRLF after its delimiter to the CRLF before the next one.
    const raw = req.body.subarray(start + delimiter.length + 2, next - 2);
    const headerEnd = raw.indexOf('\r\n\r\n');
    const headers = raw.subarray(0, headerEnd).toString('utf-8');
    const disposition = /name="([^"]*)"(?:; filename="([^"]*)")?/.exec(headers);
    parts.push({
      name: disposition?.[1] ?? '',
      filename: disposition?.[2],
      contentType: /^content-type:\s*(.+)$/im.exec(headers)?.[1].trim(),
      body: raw.subarray(headerEnd + 4),
    });
    start = next;
  }
  return parts;
}

let fixtureDir: string;
let imagePath: string;
let pageXmlPath: string;
let metsPath: string;
let csvPath: string;
let latin1CsvPath: string;
let utf16MetsPath: string;
let pdfPath: string;
let notPdfPath: string;
let emptyPdfPath: string;
// Synthetic PDF: the %PDF- header, the customary binary-marker comment, and
// every byte value 0x00–0xFF, so a text round-trip anywhere would show up.
const PDF_BYTES = Buffer.concat([
  Buffer.from('%PDF-1.7\n%', 'latin1'),
  Buffer.from([0xe2, 0xe3, 0xcf, 0xd3]),
  Buffer.from('\n1 0 obj\n<<>>\nendobj\n', 'latin1'),
  Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
  Buffer.from('\n%%EOF\n', 'latin1'),
]);
// Stand-in for a file a confused caller must not ship: a key-like text with a
// .pdf name, so the check has to look at the bytes, not the extension.
const NOT_PDF_MARKER = 'SYNTHETIC-KEY-MATERIAL-NOT-A-REAL-KEY';
const NOT_PDF_BYTES = Buffer.from(`-----BEGIN OPENSSH PRIVATE KEY-----\n${NOT_PDF_MARKER}\n`, 'latin1');
const PDF_TITLE = 'Taufregister Sankt Görgen — 1650–1700';
const IMAGE_BYTES = Buffer.from('89504e470d0a1a0a-FAKE-PNG-PAYLOAD', 'latin1');
// Windows-1252: "Müller" and "Grün" — 0xFC is ü, which is two bytes in UTF-8.
const LATIN1_CSV = Buffer.from('docId,title\n7,M\xfcller\n8,Gr\xfcn\n', 'latin1');
// UTF-16LE with a BOM, and an XML declaration that names that encoding.
const UTF16_METS = Buffer.concat([
  Buffer.from([0xff, 0xfe]),
  Buffer.from('<?xml version="1.0" encoding="UTF-16"?><mets:mets>Müller</mets:mets>', 'utf16le'),
]);

beforeAll(() => {
  process.env.TRANSKRIBUS_SESSION_ID = 'test-session-id';

  fixtureDir = mkdtempSync(join(tmpdir(), 'transkribus-ingestion-'));
  imagePath = join(fixtureDir, '0001.png');
  pageXmlPath = join(fixtureDir, '0001.xml');
  metsPath = join(fixtureDir, 'mets.xml');
  csvPath = join(fixtureDir, 'docs.csv');
  writeFileSync(imagePath, IMAGE_BYTES);
  writeFileSync(pageXmlPath, '<PcGts>page xml</PcGts>');
  writeFileSync(metsPath, '<mets:mets>from disk</mets:mets>');
  writeFileSync(csvPath, 'docId,title\n7,From Disk\n');

  latin1CsvPath = join(fixtureDir, 'docs-latin1.csv');
  utf16MetsPath = join(fixtureDir, 'mets-utf16.xml');
  writeFileSync(latin1CsvPath, LATIN1_CSV);
  writeFileSync(utf16MetsPath, UTF16_METS);

  pdfPath = join(fixtureDir, 'scan.pdf');
  notPdfPath = join(fixtureDir, 'renamed-key.pdf');
  emptyPdfPath = join(fixtureDir, 'empty.pdf');
  writeFileSync(pdfPath, PDF_BYTES);
  writeFileSync(notPdfPath, NOT_PDF_BYTES);
  writeFileSync(emptyPdfPath, Buffer.alloc(0));
});

afterAll(() => {
  rig.server?.close();
  rmSync(fixtureDir, { recursive: true, force: true });
  delete process.env.TRANSKRIBUS_SESSION_ID;
});

beforeEach(() => {
  rig.requests.length = 0;
});

describe('buildUploadDescriptor — documentUploadDescriptor body shape', () => {
  it('nests pages under a pageList wrapper (not a flat array)', () => {
    const body = buildUploadDescriptor({
      title: 'Codex Vindobonensis',
      pages: [
        { fileName: '0001.jpg', pageNr: 1 },
        { fileName: '0002.jpg', pageNr: 2, pageXmlName: '0002.xml' },
      ],
    }) as { md: Record<string, unknown>; pageList: { pages: unknown[] } };

    expect(body.md).toMatchObject({ title: 'Codex Vindobonensis' });
    expect(Array.isArray(body.pageList.pages)).toBe(true);
    expect(body.pageList.pages).toHaveLength(2);
    expect(body.pageList.pages[1]).toMatchObject({ fileName: '0002.jpg', pageNr: 2, pageXmlName: '0002.xml' });
  });

  it('carries no fabricated nrOfPages and no undefined metadata keys', () => {
    const body = buildUploadDescriptor({ title: 'T', pages: [{ fileName: 'a.jpg', pageNr: 1 }] });
    expect(body).not.toHaveProperty('nrOfPages');
    expect(JSON.stringify(body)).not.toContain('nrOfPages');
    expect(Object.keys((body as { md: Record<string, unknown> }).md)).toEqual(['title']);
  });

  it('includes author, description and relatedUploadId only when supplied', () => {
    const body = buildUploadDescriptor({
      title: 'T',
      author: 'A',
      description: 'D',
      relatedUploadId: 9,
      pages: [{ fileName: 'a.jpg', pageNr: 1 }],
    }) as { md: Record<string, unknown>; relatedUploadId?: number };
    expect(body.md).toMatchObject({ title: 'T', author: 'A', description: 'D' });
    expect(body.relatedUploadId).toBe(9);
  });
});

describe('transkribus_upload_create_structure — collId is a query param', () => {
  it('sends collId in the query string and the descriptor as the body', async () => {
    await call(uploadTools, 'transkribus_upload_create_structure', {
      collId: 5,
      title: 'Codex',
      pages: [{ fileName: '0001.png', pageNr: 1 }],
    });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toContain('/uploads?');
    expect(req.url).toContain('collId=5');
    const body = JSON.parse(req.body.toString('utf-8'));
    expect(body).not.toHaveProperty('collId');
    expect(body.pageList.pages[0]).toMatchObject({ fileName: '0001.png', pageNr: 1 });
  });

  it('keeps collId, title and pages in required[]', () => {
    const required = requiredOf(uploadTools, 'transkribus_upload_create_structure');
    expect(required).toEqual(expect.arrayContaining(['collId', 'title', 'pages']));
    expect(required).not.toContain('nrOfPages');
  });
});

describe('transkribus_upload_page — multipart PUT with an img part', () => {
  it('issues PUT with a boundary-carrying multipart content type and the image bytes', async () => {
    await call(uploadTools, 'transkribus_upload_page', { uploadId: 42, imagePath });

    const req = lastRequest();
    expect(req.method).toBe('PUT');
    expect(req.url).toBe('/rest/uploads/42');
    // The boundary is generated inside axios's real http adapter. Its absence
    // is exactly what a stubbed adapter would hide.
    expect(req.contentType).toMatch(/^multipart\/form-data;\s*boundary=/);

    const raw = req.body.toString('latin1');
    expect(raw).toContain('name="img"');
    expect(raw).toContain('filename="0001.png"');
    expect(raw).toContain(IMAGE_BYTES.toString('latin1'));
    // The old bug serialized the FormData to this JSON literal instead.
    expect(raw).not.toContain('{"img":{}}');
  });

  it('adds an xml part only when a PAGE XML path is given', async () => {
    await call(uploadTools, 'transkribus_upload_page', { uploadId: 42, imagePath });
    expect(lastRequest().body.toString('latin1')).not.toContain('name="xml"');

    await call(uploadTools, 'transkribus_upload_page', { uploadId: 42, imagePath, pageXmlPath });
    const raw = lastRequest().body.toString('latin1');
    expect(raw).toContain('name="xml"');
    expect(raw).toContain('page xml');
  });

  it('honours a fileName override for the img part', async () => {
    await call(uploadTools, 'transkribus_upload_page', { uploadId: 42, imagePath, fileName: 'scan_01.png' });
    expect(lastRequest().body.toString('latin1')).toContain('filename="scan_01.png"');
  });

  it('keeps uploadId and imagePath in required[]', () => {
    expect(requiredOf(uploadTools, 'transkribus_upload_page')).toEqual(
      expect.arrayContaining(['uploadId', 'imagePath']),
    );
  });
});

describe('transkribus_upload_create_from_mets — XML body, collId in the query', () => {
  it('sends the METS document as application/xml with collId in the query string', async () => {
    await call(uploadTools, 'transkribus_upload_create_from_mets', {
      collId: 5,
      metsXml: '<mets:mets>inline</mets:mets>',
    });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toContain('collId=5');
    expect(req.contentType).toContain('application/xml');
    expect(req.body.toString('utf-8')).toBe('<mets:mets>inline</mets:mets>');
  });

  it('reads the METS document from a local file when given a path', async () => {
    await call(uploadTools, 'transkribus_upload_create_from_mets', { collId: 5, metsFilePath: metsPath });
    expect(lastRequest().body.toString('utf-8')).toBe('<mets:mets>from disk</mets:mets>');
  });

  it('has no fabricated metsUrl parameter', () => {
    const schema = z.toJSONSchema(uploadTools['transkribus_upload_create_from_mets'].inputSchema!, {
      io: 'input',
    }) as { properties?: Record<string, unknown> };
    expect(Object.keys(schema.properties ?? {})).not.toContain('metsUrl');
  });
});

describe('bulk metadata tools — CSV media types, not JSON', () => {
  it('sends text/csv for document metadata', async () => {
    await call(uploadTools, 'transkribus_upload_bulk_update_doc_metadata', { csv: 'docId,title\n1,A\n' });
    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/rest/uploads/metadata/documents');
    expect(req.contentType).toContain('text/csv');
    expect(req.contentType).not.toContain('application/json');
    expect(req.body.toString('utf-8')).toBe('docId,title\n1,A\n');
  });

  it('sends text/csv+isad for ISAD metadata', async () => {
    await call(uploadTools, 'transkribus_upload_bulk_update_isad_metadata', { csv: 'a,b\n1,2\n' });

    // The test server answers 200 on every route, so asserting the media type
    // alone would also pass for an empty body sent to the wrong endpoint.
    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/rest/uploads/metadata/isad');
    expect(req.contentType).toContain('text/csv+isad');
    expect(req.body.toString('utf-8')).toBe('a,b\n1,2\n');
  });

  it('reads the CSV from a local file when given a path', async () => {
    await call(uploadTools, 'transkribus_upload_bulk_update_doc_metadata', { csvFilePath: csvPath });
    expect(lastRequest().body.toString('utf-8')).toBe('docId,title\n7,From Disk\n');
  });
});

describe('file payloads keep their bytes (no UTF-8 round-trip)', () => {
  // A file must reach Transkribus byte-for-byte. Decoding it to a JS string and
  // letting axios re-encode silently corrupts anything that is not already
  // UTF-8: a Windows-1252 metadata CSV loses its accented characters, and a
  // UTF-16 METS document turns to mojibake while its XML declaration still
  // claims encoding="UTF-16".
  it('sends a Windows-1252 CSV unchanged', async () => {
    await call(uploadTools, 'transkribus_upload_bulk_update_doc_metadata', { csvFilePath: latin1CsvPath });
    expect(lastRequest().body.equals(LATIN1_CSV)).toBe(true);
  });

  it('sends a UTF-16 METS document unchanged, BOM included', async () => {
    await call(uploadTools, 'transkribus_upload_create_from_mets', { collId: 5, metsFilePath: utf16MetsPath });

    const req = lastRequest();
    expect(req.body.equals(UTF16_METS)).toBe(true);
    expect(req.body.subarray(0, 2).equals(Buffer.from([0xff, 0xfe])), 'BOM survived').toBe(true);
  });

  it('sends a binary-safe METS through the multipart mets part unchanged', async () => {
    await call(collectionTools, 'transkribus_coll_create_doc_from_mets', {
      collId: 5,
      metsFilePath: utf16MetsPath,
    });
    expect(lastRequest().body.includes(UTF16_METS), 'the raw file bytes appear in the part').toBe(true);
  });

  it('still sends inline content as UTF-8', async () => {
    await call(uploadTools, 'transkribus_upload_create_from_mets', { collId: 5, metsXml: '<mets:mets>Müller</mets:mets>' });
    expect(lastRequest().body.toString('utf-8')).toBe('<mets:mets>Müller</mets:mets>');
  });
});

describe('content-or-path inputs accept exactly one', () => {
  const cases: Array<[RegisteredTools, string, string, string, Record<string, unknown>]> = [
    [uploadTools, 'transkribus_upload_create_from_mets', 'metsXml', 'metsFilePath', { collId: 5 }],
    [uploadTools, 'transkribus_upload_bulk_update_doc_metadata', 'csv', 'csvFilePath', {}],
    [uploadTools, 'transkribus_upload_bulk_update_isad_metadata', 'csv', 'csvFilePath', {}],
    [collectionTools, 'transkribus_coll_create_doc_from_mets', 'metsXml', 'metsFilePath', { collId: 5 }],
    [collectionTools, 'transkribus_coll_ead_metadata_import', 'eadXml', 'eadFilePath', { collId: 5 }],
  ];

  it.each(cases)('%# %s rejects neither/both and accepts either alone', (tools, name, inline, path, base) => {
    const schema = tools[name].inputSchema!;
    expect(schema.safeParse({ ...base }).success, 'neither should be rejected').toBe(false);
    expect(
      schema.safeParse({ ...base, [inline]: 'x', [path]: '/tmp/x' }).success,
      'both should be rejected',
    ).toBe(false);
    expect(schema.safeParse({ ...base, [inline]: 'x' }).success, 'inline alone should be accepted').toBe(true);
    expect(schema.safeParse({ ...base, [path]: '/tmp/x' }).success, 'path alone should be accepted').toBe(true);
  });
});

describe('URL-ingestion tools — the URL rides in the fileName query param, with no body', () => {
  it('createDocFromIiifUrl puts the manifest URL in fileName and sends no body', async () => {
    await call(collectionTools, 'transkribus_coll_create_doc_from_iiif', {
      collId: 5,
      url: 'https://example.org/iiif/manifest.json',
    });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toContain('/collections/5/createDocFromIiifUrl?');
    const query = new URLSearchParams(req.url.split('?')[1]);
    expect(query.get('fileName')).toBe('https://example.org/iiif/manifest.json');
    expect(req.body.length, 'the endpoint declares no request body').toBe(0);
  });

  it('createDocFromIiifUrl forwards canvasFilenameReference', async () => {
    await call(collectionTools, 'transkribus_coll_create_doc_from_iiif', {
      collId: 5,
      url: 'https://example.org/iiif/manifest.json',
      canvasFilenameReference: 'label',
    });
    const query = new URLSearchParams(lastRequest().url.split('?')[1]);
    expect(query.get('canvasFilenameReference')).toBe('label');
  });

  it('createDocFromMetsUrl puts the METS URL in fileName and sends no body', async () => {
    await call(collectionTools, 'transkribus_coll_create_doc_from_mets_url', {
      collId: 5,
      url: 'https://example.org/mets.xml',
    });
    const req = lastRequest();
    const query = new URLSearchParams(req.url.split('?')[1]);
    expect(query.get('fileName')).toBe('https://example.org/mets.xml');
    expect(req.body.length).toBe(0);
  });

  it('preserves percent-escapes already present in the URL after one query decode', async () => {
    const url = 'https://example.org/a%20b/manifest.json?x=1&y=2';
    await call(collectionTools, 'transkribus_coll_create_doc_from_iiif', { collId: 5, url });
    const query = new URLSearchParams(lastRequest().url.split('?')[1]);
    expect(query.get('fileName')).toBe(url);
  });
});

describe('transkribus_coll_create_doc_from_ftp — fileName is a query param', () => {
  it('sends fileName in the query string and no body', async () => {
    await call(collectionTools, 'transkribus_coll_create_doc_from_ftp', {
      collId: 5,
      fileName: 'incoming/scan-batch-7',
      doDeleteImportSource: true,
    });

    const req = lastRequest();
    expect(req.url).toContain('/collections/5/ingest?');
    const query = new URLSearchParams(req.url.split('?')[1]);
    expect(query.get('fileName')).toBe('incoming/scan-batch-7');
    expect(query.get('doDeleteImportSource')).toBe('true');
    expect(req.body.length).toBe(0);
  });
});

describe('transkribus_coll_create_doc_from_mets — multipart with a mets part', () => {
  it('sends the METS document as a multipart part named mets', async () => {
    await call(collectionTools, 'transkribus_coll_create_doc_from_mets', {
      collId: 5,
      metsXml: '<mets:mets>inline</mets:mets>',
    });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/rest/collections/5/createDocFromMets');
    expect(req.contentType).toMatch(/^multipart\/form-data;\s*boundary=/);
    const raw = req.body.toString('latin1');
    expect(raw).toContain('name="mets"');
    expect(raw).toContain('<mets:mets>inline</mets:mets>');
  });

  it('reads the METS document from a local file when given a path', async () => {
    await call(collectionTools, 'transkribus_coll_create_doc_from_mets', { collId: 5, metsFilePath: metsPath });
    const raw = lastRequest().body.toString('latin1');
    expect(raw).toContain('name="mets"');
    expect(raw).toContain('<mets:mets>from disk</mets:mets>');
  });
});

describe('transkribus_coll_create_doc_from_pdf — multipart with a file part', () => {
  const PDF_TOOL = 'transkribus_coll_create_doc_from_pdf';

  it.each([
    ['collections split', collectionsEntry],
    ['full server', fullEntry],
  ])('the %s advertises it with collId and pdfFilePath required', (_label, entry) => {
    const tools = toolsOf((server) => registerAll(server, entry));
    const required = requiredOf(tools, PDF_TOOL);
    expect(required).toEqual(expect.arrayContaining(['collId', 'pdfFilePath']));
    expect(required).not.toContain('title');
    expect(required).not.toContain('doDeleteImportSource');
  });

  it('POSTs the exact PDF bytes in a part named file, and nothing else when no options are given', async () => {
    await call(collectionTools, PDF_TOOL, { collId: 5, pdfFilePath: pdfPath });

    expect(rig.requests).toHaveLength(1);
    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/rest/collections/5/createDocFromPdf');
    expect(req.contentType).toMatch(/^multipart\/form-data;\s*boundary=/);

    const parts = multipartParts(req);
    expect(parts.map((p) => p.name)).toEqual(['file']);
    expect(parts[0].filename).toBe('scan.pdf');
    expect(parts[0].contentType).toBe('application/pdf');
    expect(parts[0].body.equals(PDF_BYTES), 'the file part holds the fixture bytes exactly').toBe(true);
  });

  it('sends title (UTF-8) and doDeleteImportSource as plain form fields', async () => {
    await call(collectionTools, PDF_TOOL, {
      collId: 5,
      pdfFilePath: pdfPath,
      title: PDF_TITLE,
      doDeleteImportSource: true,
    });

    const parts = multipartParts(lastRequest());
    expect(parts.map((p) => p.name)).toEqual(['file', 'title', 'doDeleteImportSource']);
    const [file, title, doDelete] = parts;
    expect(file.body.equals(PDF_BYTES)).toBe(true);
    expect(title.filename, 'title is a form field, not a file').toBeUndefined();
    expect(title.body.equals(Buffer.from(PDF_TITLE, 'utf-8'))).toBe(true);
    expect(doDelete.filename).toBeUndefined();
    expect(doDelete.body.toString('utf-8')).toBe('true');
  });

  it('sends doDeleteImportSource=false instead of dropping it', async () => {
    await call(collectionTools, PDF_TOOL, { collId: 5, pdfFilePath: pdfPath, doDeleteImportSource: false });
    const parts = multipartParts(lastRequest());
    expect(parts.map((p) => p.name)).toEqual(['file', 'doDeleteImportSource']);
    expect(parts[1].body.toString('utf-8')).toBe('false');
  });

  it.each([
    ['a missing file', () => join(fixtureDir, 'missing.pdf'), 'missing.pdf'],
    ['a file without the %PDF- header', () => notPdfPath, 'renamed-key.pdf'],
    ['an empty file', () => emptyPdfPath, 'empty.pdf'],
  ])('rejects %s before any request, without leaking content', async (_label, pathOf, fileName) => {
    const result = await collectionTools[PDF_TOOL].handler({ collId: 5, pdfFilePath: pathOf() });

    expect(result.isError).toBe(true);
    expect(rig.requests, 'no request may reach the server').toHaveLength(0);
    const text = JSON.stringify(result.content);
    expect(text).toContain(fileName);
    expect(text).not.toContain(NOT_PDF_MARKER);
    expect(text).not.toContain('test-session-id');
  });
});

describe('transkribus_page_post_transcript — PAGE XML body (#136)', () => {
  const TOOL = 'transkribus_page_post_transcript';
  const PAGE = { collId: 5, id: 7, page: 3 };
  const PAGE_XML = '<?xml version="1.0" encoding="UTF-8"?>\n<PcGts><Unicode>Grüße — ſ</Unicode></PcGts>\n';

  it('sends inline PAGE XML verbatim as application/xml', async () => {
    await call(pageTools, TOOL, { ...PAGE, pageXml: PAGE_XML });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url.split('?')[0]).toBe('/rest/collections/5/7/3/text');
    expect(req.contentType).toBe('application/xml');
    expect(req.body.equals(Buffer.from(PAGE_XML, 'utf-8'))).toBe(true);
  });

  it('sends a local file byte for byte, whatever its encoding', async () => {
    const path = join(fixtureDir, 'page-utf16.xml');
    const bytes = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('<?xml version="1.0" encoding="UTF-16"?><PcGts>Grüße</PcGts>', 'utf16le'),
    ]);
    writeFileSync(path, bytes);

    await call(pageTools, TOOL, { ...PAGE, pageXmlPath: path });

    expect(lastRequest().contentType).toBe('application/xml');
    expect(lastRequest().body.equals(bytes)).toBe(true);
  });

  it('keeps the save options in the query string', async () => {
    await call(pageTools, TOOL, {
      ...PAGE, pageXml: PAGE_XML, status: 'DONE', note: 'Spelling fixed', parent: 99, nrIsPageId: false, toolName: 'sync/1.2',
    });

    const query = new URL(lastRequest().url, 'http://localhost').searchParams;
    expect(Object.fromEntries(query)).toEqual({
      status: 'DONE', note: 'Spelling fixed', parent: '99', nrIsPageId: 'false', toolName: 'sync/1.2',
    });
  });

  it.each([
    ['neither XML input', {}],
    ['the former JSON "body"', { body: { text: 'Hello' } }],
    ['both XML inputs', { pageXml: PAGE_XML, pageXmlPath: '/tmp/page.xml' }],
  ])('refuses %s before any request', async (_label, extra) => {
    const args = { ...PAGE, ...extra };
    expect(pageTools[TOOL].inputSchema!.safeParse(args).success).toBe(false);

    const result = await pageTools[TOOL].handler(args);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('pageXmlPath');
    expect(rig.requests, 'no request may reach the server').toHaveLength(0);
  });

  it('accepts only the five published status values', () => {
    const accepts = (status: string) =>
      pageTools[TOOL].inputSchema!.safeParse({ ...PAGE, pageXml: PAGE_XML, status }).success;
    expect(['NEW', 'IN_PROGRESS', 'DONE', 'FINAL', 'GT'].filter((s) => !accepts(s))).toEqual([]);
    expect(accepts('done')).toBe(false);
    expect(accepts('REVIEWED')).toBe(false);
  });

  it('advertises the XML inputs and keeps the page coordinates required', () => {
    const schema = z.toJSONSchema(pageTools[TOOL].inputSchema!, { io: 'input' }) as {
      properties: Record<string, unknown>;
    };
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['pageXml', 'pageXmlPath']));
    expect(Object.keys(schema.properties)).not.toContain('body');
    expect(requiredOf(pageTools, TOOL).sort()).toEqual(['collId', 'id', 'page']);
  });
});

describe('transkribus_page_assign_plaintext — plain text body (#136)', () => {
  const TOOL = 'transkribus_page_assign_plaintext';
  const PAGE = { collId: 5, id: 7, page: 3 };

  it.each([
    ['multi-line text with non-ASCII characters', 'Grüße aus Görlitz\nzweite Zeile — ſ\n'],
    ['text that looks like a JSON object', '{"a": 1}'],
    ['text that looks like a JSON string', '"quoted"'],
  ])('sends %s verbatim as UTF-8 text/plain', async (_label, text) => {
    await call(pageTools, TOOL, { ...PAGE, text });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url.split('?')[0]).toBe('/rest/collections/5/7/3/plaintext');
    expect(req.contentType).toBe('text/plain; charset=utf-8');
    expect(req.body.equals(Buffer.from(text, 'utf-8'))).toBe(true);
  });

  it('keeps the save options in the query string', async () => {
    await call(pageTools, TOOL, {
      ...PAGE, text: 'x', status: 'DONE', note: 'n', parent: 99, nrIsPageId: false, toolName: 't', useExistingLayout: true,
    });

    const query = new URL(lastRequest().url, 'http://localhost').searchParams;
    expect(Object.fromEntries(query)).toEqual({
      status: 'DONE', note: 'n', parent: '99', nrIsPageId: 'false', toolName: 't', useExistingLayout: 'true',
    });
  });

  it('keeps text in required[]', () => {
    expect(requiredOf(pageTools, TOOL).sort()).toEqual(['collId', 'id', 'page', 'text']);
  });
});

describe('transkribus_coll_ead_metadata_import — the EAD document is the XML body', () => {
  const EAD_TOOL = 'transkribus_coll_ead_metadata_import';

  it('sends inline EAD as application/xml', async () => {
    await call(collectionTools, EAD_TOOL, { collId: 5, eadXml: '<ead><did>Müller</did></ead>' });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/rest/collections/5/ead');
    expect(req.contentType).toBe('application/xml');
    expect(req.body.toString('utf-8')).toBe('<ead><did>Müller</did></ead>');
  });

  it('refuses an empty inline document', () => {
    expect(collectionTools[EAD_TOOL].inputSchema!.safeParse({ collId: 5, eadXml: '' }).success).toBe(false);
  });

  it('sends a local EAD file byte for byte', async () => {
    await call(collectionTools, EAD_TOOL, { collId: 5, eadFilePath: utf16MetsPath });
    expect(lastRequest().body.equals(UTF16_METS)).toBe(true);
  });
});

describe('transkribus_recog_text2image_matching — multipart with file and jsonData parts', () => {
  const T2I_TOOL = 'transkribus_recog_text2image_matching';
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const schema = recognitionTools[T2I_TOOL].inputSchema!;
  const base = { collId: 5, modelId: 9, docId: 7 };

  /** Parse first, as the MCP server does, so the schema defaults reach the handler. */
  const run = (args: Record<string, unknown>) =>
    call(recognitionTools, T2I_TOOL, schema.parse(args) as Record<string, unknown>);

  it('sends inline text as a text/plain file part and the document ID as a JSON part', async () => {
    await run({ ...base, text: 'Müller\nTRP_PAGEBREAK\nGrün' });

    const req = lastRequest();
    expect(req.method).toBe('POST');
    const url = new URL(req.url, 'http://localhost');
    expect(url.pathname).toBe('/rest/recognition/5/9/text2ImageMatching');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      credits: 'AUTO',
      doNotDeleteWorkDir: 'true',
      preserveLineOrder: 'false',
      keepUnmatchedLines: 'false',
      useSourceLineFeeds: 'true',
      addNotMatchedTextInLastLine: 'true',
      useCurrentTranskript: 'false',
      allowDoubleMatching: 'false',
      reductionMethod: '0',
      blockThresh: '0',
      lineThresh: '0.45',
    });

    const parts = multipartParts(req);
    expect(parts.map((p) => p.name)).toEqual(['file', 'jsonData']);
    const [file, jsonData] = parts;
    expect(file.filename).toBe('transcription.txt');
    expect(file.contentType).toBe('text/plain');
    expect(file.body.toString('utf-8')).toBe('Müller\nTRP_PAGEBREAK\nGrün');
    expect(jsonData.contentType).toBe('application/json');
    expect(JSON.parse(jsonData.body.toString('utf-8'))).toEqual({ docId: 7 });
  });

  it.each([
    ['transcription.txt', 'text/plain', LATIN1_CSV],
    ['Transcription.DOCX', DOCX, PDF_BYTES],
  ])('sends the bytes of %s as %s', async (fileName, mediaType, bytes) => {
    const textFilePath = join(fixtureDir, fileName);
    writeFileSync(textFilePath, bytes);
    await run({ ...base, textFilePath });

    const [file] = multipartParts(lastRequest());
    expect(file.filename).toBe(fileName);
    expect(file.contentType).toBe(mediaType);
    expect(file.body.equals(bytes)).toBe(true);
  });

  it('uses model -1 when it matches against the stored text', async () => {
    await run({ collId: 5, docId: 7, text: 'x', useCurrentTranskript: true });

    const url = new URL(lastRequest().url, 'http://localhost');
    expect(url.pathname).toBe('/rest/recognition/5/-1/text2ImageMatching');
    expect(url.searchParams.get('useCurrentTranskript')).toBe('true');
  });

  it.each([
    ['no transcription', { ...base }],
    ['both text and a file', { ...base, text: 'x', textFilePath: '/tmp/x.txt' }],
    ['an empty text', { ...base, text: '' }],
    ['a page selection', { ...base, text: 'x', pages: '2-4' }],
    ['a file that is neither .txt nor .docx', { ...base, textFilePath: '/tmp/id_rsa' }],
    ['no model without stored text', { collId: 5, docId: 7, text: 'x' }],
  ])('rejects %s', (_label, args) => {
    expect(schema.safeParse(args).success).toBe(false);
  });

  it('requires collId and docId', () => {
    expect(requiredOf(recognitionTools, T2I_TOOL).sort()).toEqual(['collId', 'docId']);
  });
});

describe('transkribus_page_move — the target is in the query string', () => {
  it('sends moveTo, moveToDocId and nrIsPageId as query params and no body', async () => {
    await call(pageTools, 'transkribus_page_move', {
      collId: 5, id: 7, page: 3, moveTo: 1, moveToDocId: 9, nrIsPageId: false,
    });

    const req = lastRequest();
    const url = new URL(req.url, 'http://localhost');
    expect(req.method).toBe('POST');
    expect(url.pathname).toBe('/rest/collections/5/7/3');
    expect(Object.fromEntries(url.searchParams)).toEqual({ moveTo: '1', moveToDocId: '9', nrIsPageId: 'false' });
    expect(req.body).toHaveLength(0);
  });
});

describe('tools that never sent the file their route needs are gone', () => {
  const fullTools = toolsOf((server) => registerAll(server, fullEntry));

  it.each([
    'transkribus_coll_create_iob_import',
    'transkribus_doc_move_pages_by_image_names',
    'transkribus_server_bug_report',
  ])('%s is no longer registered', (name) => {
    expect(fullTools[name]).toBeUndefined();
  });
});

describe('packed-document tools that can never succeed are gone', () => {
  it.each([
    'transkribus_coll_upload_doc',
    'transkribus_coll_upload_doc_multipart',
  ])('%s is no longer registered', (name) => {
    expect(collectionTools[name]).toBeUndefined();
  });
});

describe('readLocalFile surfaces a usable error', () => {
  it('names the unreadable path instead of throwing a bare ENOENT', async () => {
    const tool = uploadTools['transkribus_upload_page'];
    const result = await tool.handler({ uploadId: 42, imagePath: join(fixtureDir, 'missing.png') });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('missing.png');
  });
});
