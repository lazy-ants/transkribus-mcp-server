// Live, read-only check for #105. Reads TRANSKRIBUS_USER and TRANSKRIBUS_PASSWORD from
// the environment, runs the documented password grant (client processing-api-client), then
// calls the three Dataset API read routes with ONLY a Bearer header and redirects disabled.
// Prints HTTP statuses, the token lifetime and response SHAPES (array length or object key
// names) — never the token, the password or any field value.
// Run from the repository root: node docs/_attachments/issue-105/probe-dataset-api.mjs
const TOKEN_URL = 'https://account.readcoop.eu/auth/realms/readcoop/protocol/openid-connect/token';
const BASE = 'https://api-dataset.transkribus.org';
const T = () => AbortSignal.timeout(20_000);
const shape = (d) => Array.isArray(d) ? 'array(' + d.length + ')' : d && typeof d === 'object' ? 'object{' + Object.keys(d).sort().join(',') + '}' : typeof d;

console.log('#105 live Dataset API check (read-only)');
const unauth = await fetch(BASE + '/v1/datasets', { signal: T(), redirect: 'manual' });
console.log('GET /v1/datasets (no token)'.padEnd(40), 'status=' + unauth.status);
if (unauth.status === 503) { console.log('VERDICT: Dataset host unavailable (503) — live check not possible'); process.exit(4); }

const { TRANSKRIBUS_USER: user, TRANSKRIBUS_PASSWORD: password } = process.env;
if (!user || !password) { console.log('TRANSKRIBUS_USER / TRANSKRIBUS_PASSWORD not set'); process.exit(2); }
const grant = await fetch(TOKEN_URL, {
  method: 'POST', signal: T(),
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'password', client_id: 'processing-api-client', username: user, password }),
});
const tokens = await grant.json().catch(() => ({}));
console.log('password grant'.padEnd(40), 'status=' + grant.status, 'expires_in=' + tokens.expires_in);
if (typeof tokens.access_token !== 'string') { console.log('VERDICT: inconclusive — no access token'); process.exit(3); }

async function get(path) {
  const r = await fetch(BASE + path, { signal: T(), redirect: 'manual', headers: { Authorization: 'Bearer ' + tokens.access_token, Accept: 'application/json' } });
  let body; try { body = JSON.parse(await r.text()); } catch { body = undefined; }
  return { status: r.status, body };
}
const firstNumericId = (d) => {
  const rows = Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : [];
  const row = rows.find((x) => x && /^\d+$/.test(String(x.id)));
  return row ? String(row.id) : null;
};

const list = await get('/v1/datasets');
console.log('GET /v1/datasets'.padEnd(40), 'status=' + list.status, 'body=' + shape(list.body));
const id = firstNumericId(list.body);
let verdict = list.status === 200 ? 'ACCEPTS' : 'does NOT accept';
if (id) {
  const versions = await get('/v1/datasets/' + id + '/versions');
  console.log('GET /v1/datasets/{id}/versions'.padEnd(40), 'status=' + versions.status, 'body=' + shape(versions.body));
  const vid = firstNumericId(versions.body);
  if (vid) {
    const splits = await get('/v1/datasets/' + id + '/versions/' + vid + '/splits');
    console.log('GET .../versions/{vid}/splits'.padEnd(40), 'status=' + splits.status, 'body=' + shape(splits.body));
  } else console.log('no numeric version id in the versions body — splits route not exercised');
} else console.log('no numeric dataset id in the list body — versions and splits routes not exercised');
console.log('VERDICT: the Dataset API ' + verdict + ' the processing-api-client Bearer token.');
