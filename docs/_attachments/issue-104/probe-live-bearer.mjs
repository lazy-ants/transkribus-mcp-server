// Live, read-only premise check for #104. Reads TRANSKRIBUS_USER and
// TRANSKRIBUS_PASSWORD from the environment, runs the documented password grant
// (client processing-api-client), then calls TrpServer with ONLY a Bearer header —
// no cookie, no /auth/login. Prints status codes, the token lifetime and response
// field NAMES; never the token, the password or any field value.
// Run from the repository root: node docs/_attachments/issue-104/probe-live-bearer.mjs
const TOKEN_URL = 'https://account.readcoop.eu/auth/realms/readcoop/protocol/openid-connect/token';
const BASE = 'https://transkribus.eu/TrpServer/rest';
const T = () => AbortSignal.timeout(20_000);
const { TRANSKRIBUS_USER: user, TRANSKRIBUS_PASSWORD: password } = process.env;
if (!user || !password) { console.log('TRANSKRIBUS_USER / TRANSKRIBUS_PASSWORD not set'); process.exit(2); }

console.log('#104 live bearer check (read-only)');
const grant = await fetch(TOKEN_URL, {
  method: 'POST', signal: T(),
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'password', client_id: 'processing-api-client', username: user, password }),
});
const tokens = await grant.json().catch(() => ({}));
console.log('password grant          status=' + grant.status, 'expires_in=' + tokens.expires_in, 'refresh_expires_in=' + tokens.refresh_expires_in, 'token_type=' + tokens.token_type);
if (typeof tokens.access_token !== 'string') { console.log('VERDICT: inconclusive — no access token'); process.exit(3); }

const shape = (d) => Array.isArray(d) ? 'array(' + d.length + ')' : d && typeof d === 'object' ? 'object{' + Object.keys(d).sort().join(',') + '}' : typeof d;
const results = {};
for (const [label, path] of [['GET /auth/details', '/auth/details'], ['GET /collections/list?nValues=1', '/collections/list?index=0&nValues=1']]) {
  const r = await fetch(BASE + path, { signal: T(), redirect: 'manual', headers: { Authorization: 'Bearer ' + tokens.access_token, Accept: 'application/json' } });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = undefined; }
  results[path] = r.status;
  console.log(label.padEnd(34), 'status=' + r.status, 'set-cookie=' + (r.headers.has('set-cookie') ? 'present' : 'absent'), 'body=' + (body === undefined ? 'non-JSON ' + (r.headers.get('content-type') ?? '') : shape(body)));
}
const bad = await fetch(BASE + '/auth/details', { signal: T(), headers: { Authorization: 'Bearer ' + tokens.access_token.slice(0, -4) + 'AAAA', Accept: 'application/json' } });
console.log('GET /auth/details (tampered token)'.padEnd(34), 'status=' + bad.status, 'content-type=' + bad.headers.get('content-type'));
console.log('VERDICT: TrpServer ' + (results['/auth/details'] === 200 ? 'ACCEPTS' : 'does NOT accept') + ' a READCOOP Bearer token without a cookie.');
