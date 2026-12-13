// Read-only probe for #116 — GET requests only, nothing is changed.
// Question: are P2PaLA models reachable through the typed /models/layout routes,
// or only through the legacy /models/{modelId} routes the *_by_id tools call?
// Run from the repository root after `npm run build`, with TRANSKRIBUS_USER and
// TRANSKRIBUS_PASSWORD set. Prints model IDs, counts, providers and booleans only.
import { transkribusRequest } from '../../../dist/services/transkribus.js';

const show = (label, value) => console.log(label.padEnd(62), value);
async function get(path, query) {
  try {
    return { ok: true, data: await transkribusRequest('GET', path, undefined, query) };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e).replace(/\s+/g, ' ').slice(0, 160) };
  }
}
const asArray = (d) =>
  Array.isArray(d) ? d : d && typeof d === 'object' ? (Object.values(d).find(Array.isArray) ?? []) : [];
const shape = (d) =>
  Array.isArray(d) ? `array(${d.length})` : d && typeof d === 'object' ? `object{${Object.keys(d).join(',')}}` : `${typeof d} ${JSON.stringify(d)?.slice(0, 40)}`;
const colIds = (d) =>
  asArray(d).map((c) => (c && typeof c === 'object' ? c.colId : c)).filter((x) => x != null).sort((a, b) => a - b);
const modelIdOf = (m) => m.modelId ?? m.id ?? m.htrId;

console.log('#116 read-only probe — GET only');
console.log('');
console.log('1. Legacy model list, P2PaLA family (raw response shape)');
let p2 = [];
for (const [type, all, onlyActive] of [['P2PaLA', false, true], ['P2PaLA', false, false], ['p2pala', false, true], ['P2PaLA', true, true]]) {
  const r = await get('/models/list', { type, all, onlyActive });
  const list = r.ok ? asArray(r.data) : [];
  show(`   GET /models/list?type=${type}&all=${all}&onlyActive=${onlyActive}`, r.ok ? `${shape(r.data)} → ${list.length} models` : `error: ${r.error}`);
  if (list.length && !p2.length) p2 = list;
}

console.log('');
console.log('2. Control: typed lists must return rows');
const providers = new Map();
for (const type of ['text', 'layout']) {
  const r = await get(`/models/${type}`, { index: 0, nValues: 1000 });
  const list = r.ok ? asArray(r.data?.trpModelMetadata ?? r.data) : [];
  show(`   GET /models/${type}?nValues=1000`, r.ok ? `${shape(r.data)} total=${r.data?.total} rows=${list.length}` : `error: ${r.error}`);
  if (type === 'layout') for (const m of list) providers.set(m.provider, [...(providers.get(m.provider) ?? []), m]);
}
show('   layout providers (rows)', [...providers].map(([p, ms]) => `${p}:${ms.length}`).join(' ') || '(none)');
const p2InLayout = [...providers].filter(([p]) => /p2pala/i.test(String(p))).flatMap(([, ms]) => ms);
show('   layout rows with a P2PaLA provider', p2InLayout.length);

const candidates = [...p2.map((m) => ({ id: modelIdOf(m), name: m.name, from: 'legacy list' })),
  ...p2InLayout.map((m) => ({ id: m.modelId, name: m.name, from: 'layout list' }))].slice(0, 3);
if (candidates.length) {
  console.log('');
  console.log('3. P2PaLA models: legacy vs typed collection lists');
  for (const { id, from } of candidates) {
    const legacy = await get(`/models/${id}/collections/list`);
    const typed = await get(`/models/layout/${id}/collections`);
    const a = legacy.ok ? colIds(legacy.data) : null;
    const b = typed.ok ? colIds(typed.data) : null;
    show(`   model ${id} (${from}) legacy`, legacy.ok ? `${a.length} collections` : `error: ${legacy.error}`);
    show(`   model ${id} (${from}) typed layout`, typed.ok ? `${b.length} collections, same=${JSON.stringify(a) === JSON.stringify(b)}` : `error: ${typed.error}`);
  }
}
console.log('');
console.log(`VERDICT: legacy P2PaLA list rows=${p2.length}; layout rows with a P2PaLA provider=${p2InLayout.length}.`);
