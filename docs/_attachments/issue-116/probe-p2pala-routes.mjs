// Read-only probe for #116 — GET requests only, nothing is changed.
// Question: are P2PaLA models reachable through the typed /models/layout routes,
// or only through the legacy /models/{modelId} routes the *_by_id tools call?
// Run from the repository root after `npm run build`, with TRANSKRIBUS_USER and
// TRANSKRIBUS_PASSWORD set. Prints model IDs, counts and booleans only.
import { transkribusRequest } from '../../../dist/services/transkribus.js';

const show = (label, value) => console.log(label.padEnd(60), value);
async function get(path, query) {
  try {
    return { ok: true, data: await transkribusRequest('GET', path, undefined, query) };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e).replace(/\s+/g, ' ').slice(0, 160) };
  }
}
const asArray = (d) =>
  Array.isArray(d) ? d : d && typeof d === 'object' ? (Object.values(d).find(Array.isArray) ?? []) : [];
const colIds = (d) =>
  asArray(d).map((c) => (c && typeof c === 'object' ? c.colId : c)).filter((x) => x != null).sort((a, b) => a - b);
const modelIdOf = (m) => m.modelId ?? m.id ?? m.htrId;

console.log('#116 read-only probe — GET only');
console.log('');
console.log('1. Legacy model list, P2PaLA family');
let p2 = [];
for (const type of ['P2PaLA', 'p2pala']) {
  for (const all of [false, true]) {
    const r = await get('/models/list', { type, all, onlyActive: true });
    const list = r.ok ? asArray(r.data) : [];
    show(`   GET /models/list?type=${type}&all=${all}`, r.ok ? `${list.length} models` : `error: ${r.error}`);
    if (list.length && !p2.length) p2 = list;
  }
}
if (p2.length) show('   fields of one entry', Object.keys(p2[0]).join(','));
if (!p2.length) {
  console.log('');
  console.log('VERDICT: no P2PaLA model is visible to this account.');
  process.exit(0);
}

console.log('');
console.log('2. Legacy collection list per P2PaLA model (first 15)');
const probed = [];
for (const m of p2.slice(0, 15)) {
  const id = modelIdOf(m);
  const legacy = await get(`/models/${id}/collections/list`);
  const n = legacy.ok ? colIds(legacy.data).length : null;
  show(`   GET /models/${id}/collections/list`, legacy.ok ? `${n} collections` : `error: ${legacy.error}`);
  probed.push({ m, id, legacy });
}
const picks = [...probed.filter((p) => p.legacy.ok && colIds(p.legacy.data).length > 0).slice(0, 3)];
if (!picks.length) picks.push(...probed.slice(0, 2));

console.log('');
console.log('3. Same models through the typed layout routes');
let covered = 0;
for (const { m, id, legacy } of picks) {
  const typedModel = await get(`/models/layout/${id}`);
  const typedColls = await get(`/models/layout/${id}/collections`);
  const sameModel = typedModel.ok && typedModel.data?.name === m.name;
  const legacySet = legacy.ok ? colIds(legacy.data) : null;
  const typedSet = typedColls.ok ? colIds(typedColls.data) : null;
  const sameSet = legacySet && typedSet && JSON.stringify(legacySet) === JSON.stringify(typedSet);
  show(`   GET /models/layout/${id}`, typedModel.ok ? `type=${typedModel.data?.type} provider=${typedModel.data?.provider} sameName=${sameModel}` : `error: ${typedModel.error}`);
  show(`   GET /models/layout/${id}/collections`, typedColls.ok ? `${typedSet.length} collections, sameSetAsLegacy=${sameSet}` : `error: ${typedColls.error}`);
  if (sameModel && sameSet) covered++;
}
console.log('');
console.log(`VERDICT: ${covered} of ${picks.length} probed P2PaLA models answer identically through /models/layout.`);
