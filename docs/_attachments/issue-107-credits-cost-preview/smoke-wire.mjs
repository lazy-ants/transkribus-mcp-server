// Manual smoke for #107: start the built admin binary over stdio and drive
// transkribus_credit_preview_costs. No request reaches Transkribus: the binary gets
// HTTPS_PROXY pointing at a local proxy, which accepts the CONNECT tunnel for
// api-credit.transkribus.org only and terminates its TLS with a throwaway certificate
// that only the child process trusts (NODE_EXTRA_CA_CERTS). The proxy therefore sees the
// exact method, URL and headers the binary sends, and answers with a canned reply. The
// bearer is a dummy value; the keyring is pointed at a service name with no entry.
//
// Usage: node smoke-wire.mjs <path-to-entry-admin.js> <scratch-dir>
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const HOST = 'api-credit.transkribus.org';
const BEARER = 'smoke-bearer-value';
const TOOL = 'transkribus_credit_preview_costs';
const [bin, dir] = process.argv.slice(2);
if (!bin || !dir) {
  console.error('usage: node smoke-wire.mjs <entry-admin.js> <scratch-dir>');
  process.exit(2);
}

const keyPath = join(dir, 'smoke-key.pem');
const certPath = join(dir, 'smoke-cert.pem');
execFileSync('openssl', [
  'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-subj', `/CN=${HOST}`, '-addext', `subjectAltName=DNS:${HOST}`,
  '-keyout', keyPath, '-out', certPath,
], { stdio: 'ignore' });

const VENDOR_BODY = {
  team: { available: 100, consumed: 0 },
  scholar: { available: 20, consumed: 12 },
  topup: { available: 50, consumed: 0 },
  source: 'legacy',
};
const requests = [];
const refusedConnects = [];
const tls = createTlsServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (req, res) => {
  const url = new URL(`https://${req.headers.host}${req.url}`);
  requests.push({ method: req.method, url: url.href, authorization: req.headers.authorization ?? '' });
  if (url.searchParams.get('nrOfPages') === '99') {
    // A redirect to another host: the bearer must not follow it.
    res.writeHead(302, { Location: 'https://elsewhere.invalid/collect' });
    res.end();
    return;
  }
  if (url.searchParams.get('nrOfPages') === '98') {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: `Rejected ${BEARER}` }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(VENDOR_BODY));
});
const proxy = createServer((req, res) => {
  res.writeHead(502);
  res.end();
});
proxy.on('connect', (req, socket, head) => {
  if (req.url !== `${HOST}:443`) {
    refusedConnects.push(req.url);
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  if (head.length) socket.unshift(head);
  tls.emit('connection', socket);
});
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [bin],
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    HTTPS_PROXY: proxyUrl,
    https_proxy: proxyUrl,
    NO_PROXY: '',
    no_proxy: '',
    NODE_EXTRA_CA_CERTS: certPath,
    TRANSKRIBUS_ACCESS_TOKEN: BEARER,
    TRANSKRIBUS_KEYRING_SERVICE: 'transkribus-mcp-smoke-no-such-service',
  },
  stderr: 'ignore',
});
const client = new Client({ name: 'smoke', version: '0.0.0' });
await client.connect(transport);

let failed = false;
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${detail}`);
  if (!ok) failed = true;
}

async function call(args) {
  const before = requests.length;
  const result = await client.callTool({ name: TOOL, arguments: args });
  return { result, sent: requests.slice(before) };
}

const REQUIRED = { nrOfPages: 12, modelType: 'text', provider: 'transkribus', docType: 0 };

// 1. Discovery.
{
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === TOOL);
  const required = [...(tool?.inputSchema.required ?? [])].sort().join(',');
  check(
    'tools/list',
    tools.length === 63 && tool?.annotations?.readOnlyHint === true && required === 'docType,modelType,nrOfPages,provider',
    `${tools.length} admin tools; ${TOOL} required=[${required}] readOnlyHint=${tool?.annotations?.readOnlyHint}`,
  );
}

// 2. Every documented option, bearer on the Credits host, vendor body unchanged.
{
  const { result, sent } = await call({ ...REQUIRED, colId: 101, modelId: 202, credits: 'COLLECTION_ONLY' });
  const req = sent.at(-1);
  check(
    'all options',
    !result.isError && sent.length === 1 && req.method === 'GET' &&
      req.url === `https://${HOST}/costs?nrOfPages=12&modelType=text&provider=transkribus&docType=0&colId=101&modelId=202&credits=COLLECTION_ONLY` &&
      req.authorization === `Bearer ${BEARER}` &&
      JSON.stringify(result.structuredContent) === JSON.stringify(VENDOR_BODY),
    `${req?.method} ${req?.url} auth=${req?.authorization === `Bearer ${BEARER}` ? 'Bearer <dummy>' : req?.authorization} source=${result.structuredContent?.source}`,
  );
}

// 3. Omitted options are not sent.
{
  const { result, sent } = await call(REQUIRED);
  const req = sent.at(-1);
  check(
    'required only',
    !result.isError && req?.url === `https://${HOST}/costs?nrOfPages=12&modelType=text&provider=transkribus&docType=0`,
    `${req?.method} ${req?.url}`,
  );
}

// 4. A redirect to another host is not followed.
{
  const before = refusedConnects.length;
  const { result, sent } = await call({ ...REQUIRED, nrOfPages: 99 });
  const text = JSON.stringify(result.content);
  check(
    'redirect not followed',
    result.isError === true && sent.length === 1 && refusedConnects.length === before && text.includes('HTTP 302'),
    `isError=${result.isError}, requests=${sent.length}, other-host CONNECTs=${refusedConnects.length - before}, ${result.content?.[0]?.text}`,
  );
}

// 5. An upstream error echoing the bearer is reported without it.
{
  const { result } = await call({ ...REQUIRED, nrOfPages: 98 });
  const text = JSON.stringify(result);
  check(
    'error without upstream detail',
    result.isError === true && !text.includes(BEARER) && text.includes('Credits API request failed: HTTP 403'),
    `${result.content?.[0]?.text}; bearer in result: ${text.includes(BEARER)}`,
  );
}

// 6. Nothing but GET /costs reached the Credits host.
check(
  'only /costs',
  requests.length === 4 && requests.every((r) => new URL(r.url).pathname === '/costs') && refusedConnects.length === 0,
  `${requests.length} requests, paths: ${[...new Set(requests.map((r) => new URL(r.url).pathname))].join(', ')}, refused CONNECTs: ${refusedConnects.length}`,
);

await client.close();
proxy.close();
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(failed ? 1 : 0);
