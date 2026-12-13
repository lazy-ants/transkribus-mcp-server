# 5.0.0 release — packed-tarball smoke test

`smoke-packed.cast` (asciinema; plain-text copy in `smoke-packed.txt`) records
`smoke-packed.sh`: build, `npm pack`, install the tarball into a clean project the
way a user gets it, run `tools/list` over stdio, then drive the tools changed in
5.0.0 through the installed binary.

Replay: `asciinema play smoke-packed.cast`

Re-run from the repository root: `bash docs/_attachments/release-5.0.0/smoke-packed.sh`

No request reaches Transkribus. `smoke-wire.mjs` starts the binary with
`HTTPS_PROXY` pointing at a local proxy that accepts the CONNECT tunnel only for
`transkribus.eu`, `api-credit.transkribus.org` and `api-dataset.transkribus.org`,
and terminates their TLS with a one-day throwaway certificate that only the child
process trusts (`NODE_EXTRA_CA_CERTS`). The proxy records the method, URL, headers
and body and answers with a canned reply (HTTP 401 with a Tomcat page for the
rejected-token case). Every credential is a dummy value, and the keyring is pointed
at a service name with no entry, so no real credential is read.

Recorded result (server 5.0.0, SDK 1.32.2, zod 4.6.7, axios 1.22.0):

- `tools/list`: 304 tools, 241 with a `required[]` array holding 431 parameters
  (4.2.0: 305 / 241 / 429). The five removed tools are absent (#114, #116); the
  Credits and Dataset tools are present (#105, #107); `transkribus_recog_run_trhtr`
  and `transkribus_pylaia_recognize` carry the retiring notice (#103).
- `transkribus_doc_list_pages` (#115): `GET …/collections/1/2/pages?index=0&nValues=10`.
- `transkribus_coll_list` (#106): `role=Owner&role=Editor` and `collId=12&collId=34`
  as repeated keys.
- `transkribus_model_add_collection` (#116): `POST …/models/text/5/collections` with
  body `{"colId":7}`.
- `transkribus_credit_preview_costs` (#107) and `transkribus_dataset_list` (#105):
  `GET https://api-credit.transkribus.org/costs?…` and
  `GET https://api-dataset.transkribus.org/v1/datasets`, each with the OIDC bearer
  and no session cookie. The OIDC bearer never reaches `transkribus.eu`.
- `TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN` (#104), with a user name and password also set:
  the TrpServer request carries `Authorization: Bearer` and no cookie, and no
  `/auth/login` is sent. A 401 returns the fixed error naming the variable, with no
  login attempt and no credential in the error or in stderr.
