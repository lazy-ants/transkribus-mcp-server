// Live probe for issue #114: what the two model-list tools and their
// replacement return from the real TrpServer. Read-only calls only.
// Run from the repository root after `npm run build`:
//   node docs/_attachments/issue-114/live-probe.mjs
// Credentials come from the server's usual sources (OS keyring, then
// TRANSKRIBUS_USER / TRANSKRIBUS_PASSWORD); nothing secret is printed.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const secretish = [process.env.TRANSKRIBUS_USER, process.env.TRANSKRIBUS_PASSWORD].filter(Boolean);
const scrub = (s) => secretish.reduce((acc, v) => acc.split(v).join('<redacted>'), s);
const short = (s, n = 160) => scrub(s.replace(/\s+/g, ' ')).slice(0, n);

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['dist/index.js'],
  env: { ...process.env, TRANSKRIBUS_PROCESSING_BACKEND: 'v1' },
  stderr: 'ignore',
});
const client = new Client({ name: 'issue-114-probe', version: '0.0.0' });
await client.connect(transport);

const { tools } = await client.listTools();
const names = new Set(tools.map((t) => t.name));
console.log(`tools/list: ${tools.length} tools`);
for (const n of ['transkribus_model_list', 'transkribus_recog_list_models', 'transkribus_model_get_by_type']) {
  console.log(`  ${n}: ${names.has(n) ? 'registered' : 'NOT registered'}`);
}

async function call(name, args) {
  if (!names.has(name)) {
    console.log(`SKIP ${name} ${JSON.stringify(args)}: not registered`);
    return;
  }
  const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 30000 });
  const text = res.content?.[0]?.text ?? '';
  if (res.isError) {
    console.log(`ERROR ${name} ${JSON.stringify(args)}: ${short(text)}`);
  } else {
    let summary;
    try {
      const body = JSON.parse(text);
      const list = Array.isArray(body) ? body : body.trpModelMetadata ?? body.list ?? body.models;
      summary = Array.isArray(list) ? `${list.length} item(s) returned` : `keys: ${Object.keys(body).join(', ')}`;
      if (body && typeof body === 'object' && 'total' in body) summary += `, total=${body.total}`;
    } catch {
      summary = `${text.length} chars of non-JSON text`;
    }
    console.log(`OK    ${name} ${JSON.stringify(args)}: ${summary}`);
  }
}

await call('transkribus_model_list', {});
for (const type of ['text', 'layout', 'smartextract', 'classifier', 'all', 'TEXT', 'htr', 'HTR', 'pylaia', 'PyLaia', 'ocr', 'la', 'baseline']) {
  await call('transkribus_model_list', { type });
}
await call('transkribus_model_list', { all: true });
await call('transkribus_recog_list_models', {});
await call('transkribus_model_get_by_type', { type: 'text', nValues: 1 });

await client.close();
