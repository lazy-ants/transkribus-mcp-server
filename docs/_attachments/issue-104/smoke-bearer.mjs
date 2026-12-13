// Manual smoke for #104 — live and read-only. Builds nothing; run from the
// repository root after `npm run build`, with TRANSKRIBUS_USER and
// TRANSKRIBUS_PASSWORD set in THIS shell (used only for the token grant below).
//
// 1. Get an access token with the documented password grant (client
//    processing-api-client). The token is never printed.
// 2. Start the built server over stdio with a minimal environment: the SDK's
//    default safe variables plus TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN and an empty
//    keyring service. No user, password, session id, DEBUG or proxy variable
//    reaches it, so legacy login is impossible — any success is the bearer path.
// 3. Call two read-only tools, then repeat with a tampered token and show the
//    error. Prints field names, counts and booleans only.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const TOKEN_URL = 'https://account.readcoop.eu/auth/realms/readcoop/protocol/openid-connect/token';
const { TRANSKRIBUS_USER: user, TRANSKRIBUS_PASSWORD: password } = process.env;
if (!user || !password) {
  console.log('TRANSKRIBUS_USER / TRANSKRIBUS_PASSWORD not set');
  process.exit(2);
}

const grant = await fetch(TOKEN_URL, {
  method: 'POST',
  signal: AbortSignal.timeout(20_000),
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'password', client_id: 'processing-api-client', username: user, password }),
});
const { access_token: token, expires_in } = await grant.json();
console.log('password grant: status', grant.status, '| expires_in', expires_in, '| token received', typeof token === 'string');
if (typeof token !== 'string') process.exit(3);

const EXPECTED_401 = 'Error: Transkribus answered HTTP 401 to a request sent with TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN';
let failures = 0;

async function withServer(accessToken, fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['dist/index.js'],
    env: {
      TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN: accessToken,
      TRANSKRIBUS_KEYRING_SERVICE: 'transkribus-mcp-smoke-104-empty',
    },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', (chunk) => { stderr += chunk; });
  const client = new Client({ name: 'smoke-104', version: '0.0.0' });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
    const leaked = stderr.includes(accessToken) || stderr.includes(token);
    console.log('  server stderr contains a token:', leaked);
    if (leaked) failures++;
  }
}

const text = (result) => result.content?.map((c) => c.text ?? '').join('') ?? '';

console.log('');
console.log('A. valid token, no other credentials in the server environment');
await withServer(token, async (client) => {
  const details = await client.callTool({ name: 'transkribus_auth_get_details', arguments: {} });
  const keys = details.structuredContent ? Object.keys(details.structuredContent).sort().join(',') : '-';
  console.log('  transkribus_auth_get_details   isError', Boolean(details.isError), '| fields', keys);
  const paged = await client.callTool({ name: 'transkribus_coll_list_paged', arguments: { index: 0, nValues: 1 } });
  const rows = (() => { try { const d = JSON.parse(text(paged)); return Array.isArray(d) ? d.length : typeof d; } catch { return 'non-JSON'; } })();
  console.log('  transkribus_coll_list_paged    isError', Boolean(paged.isError), '| rows', rows);
  if (details.isError || paged.isError) failures++;
});

console.log('');
console.log('B. tampered token');
const tampered = token.slice(0, -4) + (token.endsWith('AAAA') ? 'BBBB' : 'AAAA');
await withServer(tampered, async (client) => {
  const details = await client.callTool({ name: 'transkribus_auth_get_details', arguments: {} });
  const message = text(details);
  const leaked = message.includes(tampered) || message.includes(token);
  const expected = Boolean(details.isError) && message.startsWith(EXPECTED_401);
  console.log('  transkribus_auth_get_details   isError', Boolean(details.isError));
  console.log('  error text contains a token:', leaked);
  console.log('  error is the fixed HTTP 401 message:', expected);
  // Printed only once it is known to carry no token.
  if (!leaked) console.log('  error text:', message);
  if (leaked || !expected) failures++;
});

console.log('');
console.log(failures === 0 ? 'VERDICT: PASS' : `VERDICT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
