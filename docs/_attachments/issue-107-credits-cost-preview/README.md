# #107 — Credits API cost preview: wire smoke

`smoke-wire.cast` (asciinema; plain-text copy in `smoke-wire.txt`) records `smoke.sh`: build,
then start `dist/entry-admin.js` over stdio and drive `transkribus_credit_preview_costs`.

Replay: `asciinema play smoke-wire.cast`

Re-run from the repository root: `bash docs/_attachments/issue-107-credits-cost-preview/smoke.sh`

No request reaches Transkribus and nothing is paid for. `smoke-wire.mjs` starts the binary
with `HTTPS_PROXY` pointing at a local proxy that accepts the CONNECT tunnel for
`api-credit.transkribus.org` only and terminates its TLS with a one-day throwaway certificate
that only the child process trusts (`NODE_EXTRA_CA_CERTS`). The proxy records the method, URL
and `Authorization` header and answers with a canned reply. The bearer is a dummy value set in
`TRANSKRIBUS_ACCESS_TOKEN`; the keyring is pointed at a service name with no entry.

Recorded result (on commit 70346f6):

- `tools/list`: 63 admin tools; the preview tool requires exactly `nrOfPages`, `modelType`,
  `provider` and `docType`, and is marked read-only.
- All options: `GET https://api-credit.transkribus.org/costs?nrOfPages=12&modelType=text&provider=transkribus&docType=0&colId=101&modelId=202&credits=COLLECTION_ONLY`
  with `Bearer <dummy>`; the canned body, `source` included, comes back unchanged.
- Required fields only: no `colId`, `modelId` or `credits` on the wire; `docType=0` kept.
- A `302` to another host is not followed: one request, no CONNECT to the other host,
  `Credits API request failed: HTTP 302`. With `maxRedirects: 0` removed from the built
  client, this check fails (the binary opened a tunnel to the redirect target).
- A `403` whose body echoes the bearer is reported as `Credits API request failed: HTTP 403`,
  without the bearer.
- Only `/costs` was requested; `/user/balance` never was.
