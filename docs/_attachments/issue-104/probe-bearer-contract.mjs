// Unauthenticated probe for #104 — no credentials are read or sent.
// Question: does TrpServer declare OAuth2 bearer security, and does it treat a
// Bearer header differently from no credentials at all?
// Run from the repository root: node docs/_attachments/issue-104/probe-bearer-contract.mjs
const BASE = 'https://transkribus.eu/TrpServer/rest';
const TIMEOUT_MS = 20_000;

async function get(path, headers = {}) {
  const res = await fetch(BASE + path, { headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  return { status: res.status, wwwAuth: res.headers.get('www-authenticate'), type: res.headers.get('content-type'), text };
}

console.log('#104 unauthenticated probe');
const spec = JSON.parse((await get('/openapi.json')).text);
console.log('server version          ', spec.info?.version);
console.log('securitySchemes         ', JSON.stringify(Object.fromEntries(Object.entries(spec.components?.securitySchemes ?? {}).map(([k, v]) => [k, { type: v.type, flows: Object.keys(v.flows ?? {}), tokenUrl: Object.values(v.flows ?? {})[0]?.tokenUrl, openIdConnectUrl: v.openIdConnectUrl }]))));
console.log('global security         ', JSON.stringify(spec.security ?? null));
const login = spec.paths?.['/auth/login']?.post;
console.log('POST /auth/login        ', login ? `deprecated=${login.deprecated === true}` : 'absent');
const ops = Object.values(spec.paths ?? {}).flatMap((p) => Object.values(p));
const withSec = ops.filter((o) => Array.isArray(o.security));
console.log('operations / with own security', ops.length, '/', withSec.length);
console.log('');
for (const [label, headers] of [
  ['no credentials', {}],
  ['Bearer <invalid>', { Authorization: 'Bearer invalid-probe-token-104' }],
]) {
  const r = await get('/auth/details', headers);
  console.log(`GET /auth/details  ${label.padEnd(18)} status=${r.status} www-authenticate=${r.wwwAuth ?? '-'} type=${r.type ?? '-'} body=${JSON.stringify(r.text.replace(/\s+/g, ' ').slice(0, 140))}`);
}
