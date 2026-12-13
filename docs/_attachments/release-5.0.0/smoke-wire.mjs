// Manual smoke for 5.0.0: start the binary from an installed release tarball over
// stdio and drive the tools this release changes. No request reaches Transkribus:
// the binary gets HTTPS_PROXY pointing at a local proxy, which accepts the CONNECT
// tunnel for the three Transkribus hosts below and terminates their TLS with a
// throwaway certificate that only the child process trusts (NODE_EXTRA_CA_CERTS).
// The proxy records the exact method, URL, headers and body the release sends and
// answers with a canned reply. Every credential is a dummy value, and the keyring is
// pointed at a service name with no entry, so no real credential is read.
//
// Usage: node smoke-wire.mjs <path-to-installed-bin> <scratch-dir>
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const TRP = 'transkribus.eu';
const CREDIT = 'api-credit.transkribus.org';
const DATASET = 'api-dataset.transkribus.org';
const HOSTS = [TRP, CREDIT, DATASET];
const OIDC_BEARER = 'smoke-oidc-bearer';
const TRP_TOKEN = 'smoke-trpserver-token';
const DUMMY_PASSWORD = 'smoke-password-never-sent';

const [bin, dir] = process.argv.slice(2);
if (!bin || !dir) {
  console.error('usage: node smoke-wire.mjs <bin> <scratch-dir>');
  process.exit(2);
}

const keyPath = join(dir, 'smoke-key.pem');
const certPath = join(dir, 'smoke-cert.pem');
execFileSync('openssl', [
  'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-subj', `/CN=${TRP}`, '-addext', `subjectAltName=${HOSTS.map((h) => `DNS:${h}`).join(',')}`,
  '-keyout', keyPath, '-out', certPath,
], { stdio: 'ignore' });

const TOMCAT_401 = '<html><head><title>HTTP Status 401 - Unauthorized</title></head><body></body></html>';
const requests = [];
const refusedConnects = [];
const tls = createTlsServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const url = new URL(`https://${req.headers.host}${req.url}`);
    requests.push({
      method: req.method,
      host: url.hostname,
      url: url.href,
      authorization: req.headers.authorization ?? null,
      cookie: req.headers.cookie ?? null,
      contentType: req.headers['content-type'] ?? '',
      body: Buffer.concat(chunks).toString('utf8'),
    });
    if (url.searchParams.get('filter') === 'reject-token') {
      res.writeHead(401, { 'Content-Type': 'text/html' });
      res.end(TOMCAT_401);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"smoke":true}');
  });
});
const proxy = createServer((req, res) => {
  res.writeHead(502);
  res.end();
});
proxy.on('connect', (req, socket, head) => {
  if (!HOSTS.some((h) => req.url === `${h}:443`)) {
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

function startClient(extraEnv) {
  const stderr = [];
  const transport = new StdioClientTransport({
    command: bin,
    args: [],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      HTTPS_PROXY: proxyUrl,
      https_proxy: proxyUrl,
      NO_PROXY: '',
      no_proxy: '',
      NODE_EXTRA_CA_CERTS: certPath,
      TRANSKRIBUS_KEYRING_SERVICE: 'transkribus-mcp-smoke-no-such-service',
      ...extraEnv,
    },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (c) => stderr.push(String(c)));
  const client = new Client({ name: 'smoke', version: '0.0.0' });
  return { client, transport, stderr };
}

let failed = false;
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${detail}`);
  if (!ok) failed = true;
}

async function run(client, name, args) {
  const before = requests.length;
  const result = await client.callTool({ name, arguments: args });
  return { result, sent: requests.slice(before) };
}
const nonAuth = (sent) => sent.filter((r) => !/\/auth\//.test(new URL(r.url).pathname));

// --- Session client: legacy session cookie for TrpServer, OIDC bearer for Credits/Dataset.
const a = startClient({ TRANSKRIBUS_SESSION_ID: 'smoke-session', TRANSKRIBUS_ACCESS_TOKEN: OIDC_BEARER });
await a.client.connect(a.transport);

// 0. Tool list: removed tools gone (#114, #116), new tools present (#105, #107), notices (#103).
{
  const { tools } = await a.client.listTools();
  const names = new Set(tools.map((t) => t.name));
  const removed = [
    'transkribus_model_list', 'transkribus_recog_list_models',
    'transkribus_model_list_collections_by_id', 'transkribus_model_add_collection_by_id',
    'transkribus_model_remove_collection_by_id',
  ];
  const added = [
    'transkribus_credit_preview_costs', 'transkribus_dataset_list',
    'transkribus_dataset_list_versions', 'transkribus_dataset_get_splits',
  ];
  const stillThere = removed.filter((n) => names.has(n));
  const missing = added.filter((n) => !names.has(n));
  check('tools/list', tools.length === 304 && stillThere.length === 0 && missing.length === 0,
    `${tools.length} tools; removed still listed: [${stillThere}]; new missing: [${missing}]`);
  const retiring = ['transkribus_recog_run_trhtr', 'transkribus_pylaia_recognize'].map((n) => {
    const t = tools.find((x) => x.name === n);
    return { n, ok: /retir/i.test(`${t?.title ?? ''} ${t?.description ?? ''}`) };
  });
  check('retiring notice (#103)', retiring.every((r) => r.ok), retiring.map((r) => `${r.n}=${r.ok}`).join(', '));
}

// 1. doc_list_pages sends the page-list route with its pagination (#115).
{
  const { result, sent } = await run(a.client, 'transkribus_doc_list_pages', { collId: 1, id: 2, index: 0, nValues: 10 });
  const req = nonAuth(sent).at(-1);
  const u = req ? new URL(req.url) : null;
  check('doc_list_pages (#115)',
    !result.isError && req?.method === 'GET' && u?.pathname === '/TrpServer/rest/collections/1/2/pages' && u.searchParams.get('nValues') === '10',
    `${req?.method} ${req?.url}`);
}

// 2. coll_list sends role and collId as repeated keys (#106).
{
  const { result, sent } = await run(a.client, 'transkribus_coll_list', { collId: [12, 34], role: ['Owner', 'Editor'] });
  const req = nonAuth(sent).at(-1);
  check('coll_list (#106)',
    !result.isError && req?.method === 'GET' && req.url.includes('collId=12&collId=34') && req.url.includes('role=Owner&role=Editor') && !req.url.includes('%5B%5D'),
    `${req?.method} ${req?.url}`);
}

// 3. model_add_collection sends a TrpCollection body, { colId } (#116).
{
  const { result, sent } = await run(a.client, 'transkribus_model_add_collection', { type: 'text', modelId: 5, collId: 7 });
  const req = nonAuth(sent).at(-1);
  check('model_add_collection (#116)',
    !result.isError && req?.method === 'POST' && new URL(req.url).pathname === '/TrpServer/rest/models/text/5/collections' && req.body === '{"colId":7}',
    `${req?.method} ${req?.url} body=${req?.body}`);
}

// 4. credit_preview_costs: Credits host, OIDC bearer, no session cookie (#107).
{
  const { result, sent } = await run(a.client, 'transkribus_credit_preview_costs', { nrOfPages: 12, modelType: 'text', provider: 'transkribus', docType: 0 });
  const req = sent.at(-1);
  check('credit_preview_costs (#107)',
    !result.isError && sent.length === 1 && req.method === 'GET' &&
      req.url === `https://${CREDIT}/costs?nrOfPages=12&modelType=text&provider=transkribus&docType=0` &&
      req.authorization === `Bearer ${OIDC_BEARER}` && req.cookie === null,
    `${req?.method} ${req?.url} bearer=${req?.authorization === `Bearer ${OIDC_BEARER}`} cookie=${req?.cookie !== null}`);
}

// 5. dataset_list: Dataset host, OIDC bearer, no session cookie (#105).
{
  const { result, sent } = await run(a.client, 'transkribus_dataset_list', {});
  const req = sent.at(-1);
  check('dataset_list (#105)',
    !result.isError && sent.length === 1 && req.method === 'GET' && req.url === `https://${DATASET}/v1/datasets` &&
      req.authorization === `Bearer ${OIDC_BEARER}` && req.cookie === null,
    `${req?.method} ${req?.url} bearer=${req?.authorization === `Bearer ${OIDC_BEARER}`} cookie=${req?.cookie !== null}`);
}

// 6. Each credential stays on its own host.
{
  const oidcOnTrp = requests.filter((r) => r.host === TRP && r.authorization?.includes(OIDC_BEARER)).length;
  const cookieOffTrp = requests.filter((r) => r.host !== TRP && r.cookie !== null).length;
  check('credentials stay on their hosts', oidcOnTrp === 0 && cookieOffTrp === 0,
    `OIDC bearer on ${TRP}: ${oidcOnTrp}; cookie on Credits/Dataset: ${cookieOffTrp}`);
}
await a.client.close();

// --- Bearer client: TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN set, user and password also set (#104).
const b = startClient({
  TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN: TRP_TOKEN,
  TRANSKRIBUS_USER: 'smoke@example.invalid',
  TRANSKRIBUS_PASSWORD: DUMMY_PASSWORD,
});
await b.client.connect(b.transport);
const bStart = requests.length;

// 7. A TrpServer call goes out with the Bearer only: no cookie, no /auth/login.
{
  const { result, sent } = await run(b.client, 'transkribus_coll_list', { collId: [12] });
  const req = sent.at(-1);
  const logins = sent.filter((r) => new URL(r.url).pathname.endsWith('/auth/login')).length;
  check('TrpServer bearer (#104)',
    !result.isError && sent.length === 1 && req.host === TRP && req.authorization === `Bearer ${TRP_TOKEN}` && req.cookie === null && logins === 0,
    `${req?.method} ${req?.url} bearer=${req?.authorization === `Bearer ${TRP_TOKEN}`} cookie=${req?.cookie !== null} logins=${logins}`);
}

// 8. A 401 gets the fixed message, no legacy login, no credential in the error.
{
  const { result, sent } = await run(b.client, 'transkribus_coll_list', { filter: 'reject-token' });
  const text = JSON.stringify(result.content);
  const logins = sent.filter((r) => new URL(r.url).pathname.endsWith('/auth/login')).length;
  check('TrpServer bearer 401 (#104)',
    result.isError === true && text.includes('TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN') && sent.length === 1 && logins === 0 &&
      !text.includes(TRP_TOKEN) && !text.includes(DUMMY_PASSWORD),
    `isError=${result.isError} requests=${sent.length} logins=${logins} token in error=${text.includes(TRP_TOKEN)}`);
}
await b.client.close();
{
  const leaked = [...a.stderr, ...b.stderr].join('').match(new RegExp(`${TRP_TOKEN}|${OIDC_BEARER}|${DUMMY_PASSWORD}`));
  const bLogins = requests.slice(bStart).filter((r) => new URL(r.url).pathname.endsWith('/auth/login')).length;
  check('no credential in stderr, no login in bearer mode', !leaked && bLogins === 0, `stderr credential=${Boolean(leaked)} logins=${bLogins}`);
}

check('only Transkribus hosts contacted', refusedConnects.length === 0, `refused CONNECTs: [${refusedConnects}]`);
proxy.close();
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(failed ? 1 : 0);
