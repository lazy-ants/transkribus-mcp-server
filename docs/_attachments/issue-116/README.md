# #116 — read-only route probe

`probe-p2pala-routes.mjs` asks one question with GET requests only: are P2PaLA models
reachable through the typed `/models/layout` routes, or only through the legacy
`/models/{modelId}/collections/…` routes the removed `*_by_id` tools called?

Run 2026-12-13 against TrpServer 4.70.0-SNAPSHOT with a normal (non-admin) account,
from the repository root after `npm run build`, with `TRANSKRIBUS_USER` and
`TRANSKRIBUS_PASSWORD` set and `TRANSKRIBUS_KEYRING_SERVICE` pointed at an empty
service. Recording: `probe-p2pala-routes.cast`; plain text: `probe-p2pala-routes.txt`.

Result: `type=P2PaLA` is a valid legacy type (`p2pala` is rejected with 400), and the
legacy list answers with an empty array, active or not; listing every model needs admin
rights. The control works: the typed lists return 491 text and 32 layout models, and
none of the layout models has a P2PaLA provider (CITlab-Baselines, fields, tables). So
no model reachable by this account needed the legacy routes, and the three tools were
removed.
