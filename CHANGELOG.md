# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

- npm package: [`@lazyants/transkribus-mcp-server`](https://www.npmjs.com/package/@lazyants/transkribus-mcp-server)
- MCP Registry: [`io.github.lazyants/transkribus`](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.lazyants/transkribus)

## [Unreleased]

## [6.1.1] — 2026-12-18

Fixes PyLaia training for right-to-left scripts. 279 tools, as before.

### Fixed

- `transkribus_pylaia_train` with `reverseText: true` also sends `reverseTextExcludeDigits`, as the
  Transkribus site does. Without it, numbers were reversed together with the text, so a model for a
  right-to-left script was trained on "5781" where the page shows "1875" (#154).

## [6.1.0] — 2026-12-18

Fixes the training options of `transkribus_pylaia_train` and the README and license in the npm
package. 279 tools, as before.

### Added

- `useExistingLinePolygons` on `transkribus_pylaia_train` trains on the line polygons stored with
  the pages instead of recalculating them, as on the Transkribus site (#152).

### Fixed

- `transkribus_pylaia_train` sends `omitLinesByTag`, `reverseText`, `imgType`,
  `customAbbrevsTraining`, `customTagTraining` and `trainProperties` in `customParams`, the only
  place where the contract has them. It sent them as top-level fields, which the contract does not
  have, so a model could be trained on lines that the caller wanted to leave out. A call without
  these options sends the same request as before (#152).
- The npm package contains this project's own README and license (FSL-1.1-MIT) again. Versions
  2.0.0 to 6.0.0 contained the README and license of the MCP Registry instead, because the
  publish workflow unpacked the registry's publishing tool over them. The workflow now takes
  only the program from that archive and stops if either file changes (#151).

## [6.0.0] — 2026-12-18

Breaking: 27 tools are removed (see Removed): 21 that call routes TrpServer does not have, 3
that never sent the file or form fields their route needs, and 3 for the withdrawn Dataset
API. Some inputs change too: `transkribus_page_post_transcript` takes `pageXml` or
`pageXmlPath` instead of `body`, `transkribus_coll_ead_metadata_import` takes `eadXml` or
`eadFilePath` instead of `fileName`, and `transkribus_recog_text2image_matching` requires
`text` or `textFilePath` and refuses `pages` (see Fixed).
The default Processing v1 backend now offers the same six tools as v2, so there are
279 tools with either backend.

### Added

- `transkribus_processing_longpoll` and `transkribus_processing_get_result_zip` work with the
  default v1 backend. They were available only with `TRANSKRIBUS_PROCESSING_BACKEND=v2` (#127).
- With v1, the Processing tools accept a job's UUID as `processId`, not only its number (#127).
- With v1, submit and status results add `terminal`, `pollingAvailable` and `linksByRel` to the
  API's fields, as v2 already did. `CANCELLED` counts as a terminal status (#127).

### Changed

- The description of `image.imageUrl` on `transkribus_processing_submit_image` and the README
  now say that the Transkribus documentation no longer lists image URLs. The field stays: both
  live services still name it in their own contract, and v1 accepted a submission with it on
  2026-12-18. No text recognition was run, and v2 was not sent an image URL (#134).
- `transkribus_credit_preview_costs` says that Transkribus no longer documents the Credits API
  (withdrawn on 2026-12-14), so it can change without notice. The call was checked live for the
  first time on 2026-12-18 and works; the `provider` description now names two values that the
  API accepts, `PyLaia` and `TrHtr` (#139).
- `transkribus_recog_run_trhtr` and `transkribus_pylaia_recognize` say that the retirement of
  stored-document recognition was announced and that Transkribus no longer publishes the
  announcement. The dead link to it is gone from both descriptions, the README and the API
  reference resource. The README and the resource link the vendor guide "Recognise a stored
  page" instead. Names, inputs and requests are unchanged (#139).

### Removed

- Eleven tools that called routes TrpServer 4.70.0 no longer has. The routes were in the
  server's route list (WADL) on 2025-12-10 and are now in neither the WADL nor the OpenAPI
  document. The one that misled was `transkribus_model_get`: the server now reads the ID in
  `GET /models/{modelId}` as a model type and answers 200 with an empty list, so every model
  looked as if it did not exist. Removing tools is a breaking change (#135).

  | Removed tool | Use instead |
  |---|---|
  | `transkribus_model_get` | `transkribus_model_get_details`, which also takes the model family as `type` |
  | `transkribus_model_update` | `transkribus_model_update_by_type` |
  | `transkribus_model_delete` | `transkribus_model_delete_by_type` |
  | `transkribus_search_keyword` | `transkribus_search_fulltext`; it has no probability, fuzzy or sorting options |
  | `transkribus_coll_find_documents_old` | `transkribus_coll_find_documents`, which takes the same filters |
  | `transkribus_coll_delete_empty` | No equivalent. `transkribus_coll_delete` deletes a collection, but the API does not document whether it refuses one that still has documents, so check with `transkribus_coll_count_docs` first |
  | `transkribus_model_get_field_params` | None |
  | `transkribus_credit_handle_order` | None |
  | `transkribus_admin_get_job_log` | None |
  | `transkribus_admin_move_field_model` | None |
  | `transkribus_admin_move_table_model` | None |

- Ten tools that call routes TrpServer does not have. No published contract lists the routes,
  and the eight read routes answered 404 or 405 to a logged-in account on 2026-12-18 (the two
  write routes were not called). Removing tools is a breaking change (#137).
  - `transkribus_doc_remove_from_collection`: use `transkribus_coll_remove_doc`.
  - `transkribus_doc_list_collections_paged`: use `transkribus_doc_list_collections`, which
    takes the same paging parameters.
  - `transkribus_page_get_transcript`: use `transkribus_page_list_transcripts`, which returns
    the address of each version's PAGE XML.
  - `transkribus_stat_update_page_status`: use `transkribus_page_update_transcript_status`,
    which sets the status of one transcript version.
  - No replacement: `transkribus_doc_get_costs`, `transkribus_doc_get_test_set`,
    `transkribus_doc_get_train_data`, `transkribus_doc_get_validation_data`,
    `transkribus_coll_subscribe_get`, `transkribus_recog_get_add_info`.
- `transkribus_dataset_list`, `transkribus_dataset_list_versions` and
  `transkribus_dataset_get_splits`. Transkribus withdrew the Dataset API documentation on
  2026-12-14. On 2026-12-18 the list route no longer existed, so dataset IDs cannot be looked
  up. The two other routes answered "not found" for every dataset ID that a normal account
  sees in model metadata. No call was ever seen succeeding. The `datasetId` and
  `datasetVersionId` filters of `transkribus_model_get_by_type` are a TrpServer feature and
  stay (#139).
- Three tools that never sent the file or the form fields their route needs, so no call could
  succeed. Removing tools is a breaking change (#138).
  - `transkribus_doc_move_pages_by_image_names`: use `transkribus_page_move`, one page at a time.
  - No replacement: `transkribus_coll_create_iob_import`, `transkribus_server_bug_report`.

### Fixed

- `transkribus_page_get_plaintext` and `transkribus_doc_get_plaintext` failed on every page,
  because TrpServer has no `GET .../plaintext` route. They now read the page's current
  transcript from `GET .../{page}/text` and return its lines in reading order, tables
  included. `transkribus_page_get_plaintext` returns the text itself instead of a JSON string
  (#137).
- `transkribus_recog_text2image_matching` sends the transcription. Pass it as `text` or as
  `textFilePath` (a local `.txt` or `.docx` file); exactly one is required. The request is now
  `multipart/form-data` with the parts `file` and `jsonData`, as the Transkribus web app sends it.
  `modelId` may be omitted when `useCurrentTranskript` is true. The contract has no page
  selection, so the job covers the whole document and a call that passes `pages` is refused (#138).
- `transkribus_coll_ead_metadata_import` sends the EAD document as `application/xml`, from `eadXml`
  or `eadFilePath`; exactly one is required. It sent a JSON object with a `fileName`, and that
  parameter is gone (#138).
- `transkribus_page_move` sends `moveTo`, `moveToDocId` and `nrIsPageId` in the query string, where
  the contract reads them. It sent them in a JSON body. It is also no longer marked as safe to
  repeat, because a second call moves whichever page now has that number (#138).
- The three #138 requests are checked against the published TrpServer 4.70.0 contract and a local
  test server. They were not tested live, because each call changes data in a Transkribus account.
- The v1 tool descriptions and the README no longer say that results are kept for two days.
  The current v1 contract does not state a period (#127).
- `transkribus_page_post_transcript` sends the page as PAGE XML with
  `Content-Type: application/xml`, the only body that the published contract of
  `POST /collections/{collId}/{id}/{page}/text` names. It sent a JSON object. The XML comes from
  `pageXml` (inline) or `pageXmlPath` (a local file, sent byte for byte); exactly one is
  required, and the former `body` parameter is gone. `status` accepts only the published values
  `NEW`, `IN_PROGRESS`, `DONE`, `FINAL` and `GT` (#136).
- `transkribus_page_assign_plaintext` sends `text` itself as UTF-8 `text/plain` instead of a
  `{ "text": … }` JSON object (#136).
  This and the `transkribus_page_post_transcript` fix are checked against the published
  TrpServer 4.70.0 contract and a local test server. They were not tested live: no transcript
  was written to a Transkribus account.
- HTTP 429 from the Processing API is no longer reported as rate limiting only. The error now
  says that the account has no credits left or that a usage limit applies, and to check the
  balance. `transkribus_processing_submit_image` fails at once on a 429 instead of sending the
  job again up to three times; read requests are still retried (#140).

## [5.1.0] — 2026-12-18

Aligns the Processing tools with the published Transkribus API 2.0.0 contract. 304 tools by
default, 306 with Processing v2, as before.

### Added

- `content: "full"` on `transkribus_processing_get_status` and, with v2,
  `transkribus_processing_longpoll` returns the job's `content` as lossless `page-full/1` JSON
  (tables and cells, non-text and nested regions, confidence values, reading order, page
  metadata). Such a result can be sent back as the `content` of a new job on the same image,
  within the API's input rules. Without the parameter, requests and responses are unchanged
  (#128).

### Removed

- `lineDetection.textRegionClusteringType` is gone from the
  `transkribus_processing_submit_image` schema. Transkribus API 2.0.0 does not allow the field.
  A call that still passes it is refused with an error naming the field, before a job is
  submitted (#128).

### Fixed

- `image.base64` accepts a `data:` URI prefix, as the API documents; it was rejected locally
  before any request was sent. The 20 MB limit counts the image data without the prefix, and
  the descriptions name all accepted formats: JPEG, PNG, TIFF, BMP and JPEG 2000 (#128).

## [5.0.0] — 2026-12-13

Breaking: five tools that could not do their job are removed (see Removed). Everything else
is additive or a fix: a Credits API cost preview, Dataset API discovery, and opt-in OAuth2
bearer authentication for TrpServer. 304 tools by default, 306 with Processing v2.

### Added

- `transkribus_credit_preview_costs` previews how a job would draw credits from the
  team, scholar and top-up pools: `GET /costs` on the Credits API
  (`https://api-credit.transkribus.org`), with the same OIDC bearer as the Processing
  tools. It forwards `nrOfPages`, `modelType`, `provider`, `docType` and the optional
  `colId`, `modelId` and `credits`, and returns the vendor response unchanged,
  including `source`. The bearer goes only to that host, and no other Credits route is
  called. The legacy `transkribus_credit_get_costs` is unchanged. The tool is in the
  full server and the admin split (#107).
- Dataset discovery: `transkribus_dataset_list`, `transkribus_dataset_list_versions` and
  `transkribus_dataset_get_splits` read `GET /v1/datasets`, `GET /v1/datasets/{id}/versions`
  and `GET /v1/datasets/{id}/versions/{vid}/splits` on the Dataset API
  (`https://api-dataset.transkribus.org`), with the same OIDC bearer as the Processing
  tools. The bearer goes only to that host, and the vendor response is returned unchanged.
  Positive int32 dataset and version IDs feed the `datasetId` / `datasetVersionId`
  filters of `transkribus_model_get_by_type`. The tools are in the full server and the
  models split (#105).
- Opt-in OAuth2 bearer authentication for the legacy TrpServer REST API. Set
  `TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN` to a READ-COOP access token, and every TrpServer request
  sends `Authorization: Bearer` to `https://transkribus.eu` instead of a session cookie, with no
  `/auth/login`. A rejected token (invalid or expired) returns an error naming the variable and
  never falls back to legacy login; a token echoed in an error response is redacted. The server
  does not refresh the token. Defaults, legacy login and the Processing, Credits and Dataset
  APIs (`TRANSKRIBUS_ACCESS_TOKEN`) are unchanged (#104).

### Changed

- OIDC token errors read "Transkribus OIDC authentication failed" and "Transkribus OIDC
  token refresh failed" instead of naming the Processing API, and the missing-credentials
  error says the account is required "for the Transkribus Processing, Credits and Dataset
  APIs", because the Credits and Dataset APIs use the same token (#107, #105).

### Deprecated

- `transkribus_recog_run_trhtr` and `transkribus_pylaia_recognize` are marked as retiring
  in their MCP title and description. Transkribus is retiring text recognition on documents
  stored in a collection (TrHtr and PyLaia decoding) and has announced no date. The live
  API still serves both, so their names, inputs and requests are unchanged. The README and
  the API reference resource point new work to the single-image Processing workflow,
  whose results are not written to stored collection pages (#103).

### Removed

- `transkribus_model_list_collections_by_id`, `transkribus_model_add_collection_by_id`
  and `transkribus_model_remove_collection_by_id`. They called TrpServer's legacy
  `/models/{modelId}/collections/…` routes, which serve only P2PaLA layout models
  (the vendor's own client uses them for nothing else). For any other model the list
  returned `[]` even when the model was shared into a collection, and the add failed
  with 400 `Invalid type: null`. A normal test account lists no P2PaLA models. Use
  `transkribus_model_list_collections`, `transkribus_model_add_collection` and
  `transkribus_model_remove_collection` instead; they take the model family as
  `type`. Removing tools is a breaking change, hence the major version (#116).
- `transkribus_model_list` and `transkribus_recog_list_models`: no call to either
  could succeed. `GET /models/list` rejects every model type with 400 `Invalid
  type` and answers `all=true` with 403 for non-admin accounts; `GET
  /recognition/list` is deprecated and answers 404. Use
  `transkribus_model_get_by_type` (`GET /models/{type}`, for example
  `type=text`) instead; it takes the same `collId`, `userid`, `filter`,
  `releaseLevel` and `prov` filters (#114).

### Fixed

- `transkribus_doc_list_pages` returns the document's pages: it sends
  `GET /collections/{collId}/{id}/pages` with its `index`, `nValues`, `sortColumn` and
  `sortDirection`. Before, it sent `GET /collections/{collId}/{id}/list`, the deprecated
  metadata alias, which returns the document metadata and ignores pagination (#115).
- `transkribus_model_add_collection` sends the collection as a TrpCollection body,
  `{ colId }`, as the OpenAPI spec and the vendor's client do. It sent `{ collId }`,
  a field TrpCollection does not have (#116).
- `transkribus_coll_list` takes `role` and `collId` as arrays and sends them as repeated
  query keys (`collId=12&collId=34`), as `GET /collections` declares. Before, both were
  single strings, so a call with several collection IDs or roles was rejected before any
  request. A single role, or a single ID as a number or numeric string, is still accepted
  (#106).

### Security

- `cross-spawn` 7.1.2 clears three Windows command and argument injection advisories
  (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) in the production
  dependency tree (#117).

## [4.2.0] — 2026-11-13

All three changes follow the live TrpServer OpenAPI 4.69.0. 305 tools by default,
307 with Processing v2.

### Added

- `transkribus_coll_create_doc_from_pdf` creates a document from a local PDF in one
  call: `POST /collections/{collId}/createDocFromPdf`, multipart part `file` plus
  optional `title` and `doDeleteImportSource`. A file that does not start with the
  `%PDF-` header is refused before any request is sent. The tool is in the full
  server and the collections split. The other two packed-document upload tools
  removed in 4.0.0 stay removed (#96).
- `transkribus_model_get_by_type` takes the dataset filters `datasetId`,
  `datasetVersionId`, `minNrOfTrainGtPages` and `minNrOfValidationGtPages`, and
  `dataSetReleaseLevel` (#95).

### Fixed

- `transkribus_doc_export` and `transkribus_coll_export` send their options as the
  `ExportParameters` request body the service reads: formats in `commonPars`, format
  options in `altoPars`, `pdfPars`, `teiPars` and `docxPars`, and the page range as
  the `pages` query parameter. Before, the document export put every flag in the
  query string and the collection export sent `{ pages, format }`, so no requested
  format or option reached the service. The flat flags and `format` are removed;
  the default export (METS, images, PAGE XML, ALTO, latest version) is unchanged.
  The collection export also takes a document and page selection (#94).
- `transkribus_model_get_by_type` accepts several values for `releaseLevel`,
  `isoLanguages`, `scriptTypes`, `labels` and `centuries`, and enforces the facet
  bounds (`facetLimit` 10–500, `minFacetCount` 1–10). A single value still works
  as before. Array query values are now sent as repeated keys (`labels=a&labels=b`),
  the format the service reads; no other tool sends arrays in the query (#95).
- Model tool descriptions name the current model families (text, layout,
  smartextract) instead of `htr, la, ocr` (#95).
- `hono` 4.13.18 clears five moderate advisories in the production dependency
  tree (#97).

## [4.1.1] — 2026-11-07

### Security

- Dependency updates clear every production `npm audit` finding published since
  4.1.0 (1 critical, 4 high, 4 moderate). `@modelcontextprotocol/sdk` 1.32.2 fixes
  OAuth credential, bearer-token and request-size advisories; `zod` 4.6.7 fixes
  memory exhaustion on oversized collections; `axios` 1.21.0 with
  `follow-redirects` 1.16.2 stops credential headers following cross-origin
  redirects. Transitive `proxy-addr`, `body-parser`, `qs`, `fast-uri`,
  `ip-address` and `@hono/node-server` are on patched releases. No tool or
  configuration changes.

## [4.1.0] — 2026-10-03

### Added

- Optional Developer Platform v2 beta backend selected with
  `TRANSKRIBUS_PROCESSING_BACKEND=v2`, using the published staging host.
  Metagrapho v1 remains the default with its existing four tools and numeric IDs.
  v2 accepts numeric IDs and UUIDs, reports `CANCELLED` as terminal, indexes job
  links by stable `rel`, and describes its 24-hour result retention.
- v2-only `transkribus_processing_longpoll`, including an optional polling
  interval and non-error timeout results for HTTP 408 or a 45-second deadline,
  and `transkribus_processing_get_result_zip`, returning a bounded ZIP archive
  as base64 with filename and MIME type. OIDC authentication and PAGE/ALTO XML
  remain compatible across both backends. Closes #75.

### Fixed

- Bodiless legacy REST requests omit `Content-Type`, including axios's automatic
  form-content fallback, so query-only PyLaia recognition no longer triggers an
  empty JSON-body parse. JSON bodies and explicit XML/CSV/multipart encoding are
  preserved. Fixes #71.
- ATR sends `colId` and maps a supplied `pageNr` to the string `pageStr`, keeping
  recognition limited to the requested page. Omitting `pageNr` continues to
  recognize the whole document. Fixes #72.
- OCR sends collection, document and options in query parameters, mapping
  `docId` to `id` and `ocrType` to `type`. The deprecated optional `id` is a
  document-ID alias and must match `docId`; a conflicting value fails before
  submitting recognition. Fixes #76.
- Adding a recognition model to another collection sends the destination as the
  `collId` query parameter with no body. Fixes #77.
- Published packages exclude compiled test files. MCP Registry metadata now
  describes account credentials, tokens, and keyring configuration. Fixes #80.

## [4.0.0] — 2026-09-07

Breaking: three ingestion tools are gone (see **Removed**). The tool count goes
from 300 to 304.

### Added

- Support for the Transkribus **Metagrapho ("Processing") API** — 4 tools
  (`transkribus_processing_submit_image`, `_get_status`, `_get_page_xml`,
  `_get_alto_xml`), a `transkribus-mcp-processing` entry point, and a dedicated
  client in `src/services/metagrapho.ts`. It authenticates with the READCOOP SSO
  password grant (client `processing-api-client`) using the existing
  `TRANSKRIBUS_USER` / `TRANSKRIBUS_PASSWORD`, refreshes the token automatically,
  and accepts `TRANSKRIBUS_ACCESS_TOKEN` to skip the exchange. Closes #22.
- `transkribus_job_wait` — polls a job until it reaches `FINISHED`, `FAILED` or
  `CANCELED`, so an LLM client no longer burns a turn per "still RUNNING" poll.
  When the finished job's `result` carries an `http(s)` URL — an export's ZIP or
  PDF, typically — it is surfaced as `downloadUrl` instead of being left for the
  caller to dig out of the raw job JSON. The wall-clock budget is enforced by
  racing each poll against one absolute deadline rather than by adding up
  sleeps: the shared HTTP client can spend unbounded time in a login, a 401
  re-login or a 429 backoff, and none of those are individually bounded. A
  timed-out result is a normal result, not an error — call again to keep
  waiting. Defaults: poll every 5s, wait up to 30s, which returns before the MCP
  SDK's 60s default client timeout.
- `transkribus_doc_get_plaintext` — the transcribed text of a whole document in
  one call with `--- page N ---` separators, replacing one tool call per page.
  Bounded by both a 100-page and a 100 000-character budget per call; when
  either stops the walk the result carries `nextStartPage`, so a long document
  is read in successive calls rather than failing. A page that has no transcript
  is reported inline and does not abort the rest of the document.
- `transkribus_page_get_image` — a page scan as an MCP image content block, so a
  multimodal client can look at the manuscript next to its HTR output.
  Thumbnail by default. The image URL comes from the API's own page metadata and
  is downloaded with a bare HTTP client: no session cookie reaches the image
  host, only `https` on `transkribus.eu` (or a subdomain) is accepted, that check
  runs again on every redirect hop, the response must be an `image/*`, and a
  byte cap (5 MB by default) is enforced while the response accumulates.
- Credentials are read from the OS keyring before the environment, so an MCP
  client config file no longer has to carry the Transkribus account password in
  clear text. One entry per value under a configurable service name
  (`transkribus-mcp` by default, `TRANSKRIBUS_KEYRING_SERVICE` to override),
  accounts `user`, `password` and `session-id`; each value falls back to its
  existing environment variable independently, so current setups keep working
  unchanged. The keyring is optional in every sense: `@napi-rs/keyring` is an
  `optionalDependency` loaded lazily, and an absent, locked or slow store
  degrades to the environment — bounded at 5 seconds, because a hung credential
  store would otherwise stall the MCP stdio handshake. Credentials added,
  corrected or rotated while the server runs are picked up: re-authentication
  after a 401 re-reads both sources rather than reusing the snapshot the
  process started with. README and SECURITY.md document the setup commands and
  the resolution order. Ported from lexware-mcp-server 4.2.0 (#44).
- `UserIdSchema`, and `paginationIndex`/`paginationNValues`/`paginationWithDefaults`
  in `src/schemas/common.ts`.
- `src/tests/schema-coercion.test.ts`, two ratchets over the whole registered tool
  surface: no required numeric parameter may reject its own string form — bare or
  inside an array — and every default the server applies must be advertised in
  `tools/list`. Both scan the live schemas, so a new tool that reintroduces either
  defect fails CI by name.

### Changed

- `src/entries.ts` now holds one registrar array per entry point, consumed by the
  entry file, by `index.ts` and by the smoke test. Each list had been written out
  three or four times, and the test re-registered the modules itself — so it
  asserted its own copy rather than the shipped one, and dropping a registrar
  from an entry file left the corresponding test green. Part of #34.
- `index` now rejects a negative start index across all pagination parameters,
  and `index`/`nValues`/`sortDirection` descriptions are the same everywhere.
  Previously the 32 tools using the shared `PaginationParams` and the 18 with
  hand-rolled copies disagreed on both.
- Deleted the seven unused response-interface modules under `src/types`. Nothing
  in the repo imported them: tool handlers type their responses through
  `transkribusRequest<T>`'s `unknown` default, so the interfaces described a
  contract nothing checked. Part of #34.
- Dependency bumps: axios 1.19.0 → 1.20.0, zod 4.4.3 → 4.5.4, eslint
  10.8.1 → 10.9.1, globals 17.11.0 → 17.12.0, typescript-eslint 8.67.0 → 8.69.0.

### Removed

- **`transkribus_coll_create_doc_from_pdf`, `transkribus_coll_upload_doc` and
  `transkribus_coll_upload_doc_multipart`.** Their wire formats appear in no
  public Transkribus client and could never have succeeded against the live
  server. A client calling one of them was already getting an error; it now gets
  an unknown-tool error instead. Use the corrected `transkribus_coll_create_upload`
  + `transkribus_coll_put_upload` pair, or `transkribus_coll_create_doc_from_mets`.
  Part of #28.

### Fixed

- **Document ingestion works end to end.** Nine ingestion tools sent a JSON body
  to endpoints that require multipart, XML, CSV or bare query parameters, so
  there was no working way to get a document into Transkribus. The contracts were
  re-derived from the live TrpServer WADL and the official Java client, then
  confirmed against the live server. `POST /uploads` takes `collId` as a query
  parameter and a body that is either a `documentUploadDescriptor`
  (`{ md, pageList: { pages } }` — a wrapper object, not a flat array) or a METS
  XML document sent as `application/xml`; `PUT /uploads/{uploadId}` is real
  multipart with parts `img` and `xml`, fed from local file paths;
  `createDocFromIiifUrl` / `createDocFromMetsUrl` / `ingest` read the URL from the
  `fileName` query parameter and no longer send an unread body;
  `createDocFromMets` is multipart with a part named `mets`; the bulk metadata
  endpoints take `text/csv` and `text/csv+isad`. Files are sent as raw bytes
  rather than decoded and re-encoded, so a Windows-1252 metadata CSV or a UTF-16
  METS document arrives intact. Closes #28.
- Every REQUIRED numeric tool parameter now accepts a string-encoded number, so
  an MCP client that serializes numbers as JSON strings can call every tool.
  `intCoerce` was applied to 191 parameters in 2.0.1; a measurement of all
  registered tools — every parameter that accepts the number 3 but rejects the
  string `"3"` — found 24 required stragglers it had missed, in nine modules.
  Each one made its tool uncallable from such a client with no workaround, since
  a required parameter cannot simply be omitted. The 18 hand-rolled
  `index`/`nValues` pagination blocks are coerced too, and now come from
  `src/schemas/common.ts` rather than being copy-pasted. Their existing default
  values are unchanged: these parameters go straight into the query string, so
  `nValues=0` and an omitted `nValues` are different requests. Numeric ARRAY
  parameters are covered too: five required ones (`userIds`, `documentIds` ×2,
  `pageIds` ×2) accepted `[1, 2]` but rejected `["1", "2"]`, which fails a
  string-serializing client exactly as a bare number does. (#33)
- 16 parameters applied a default the server never published in `tools/list`,
  in `models.ts` and `collections-pages.ts`. Zod 4 renders a `z.preprocess` pipe
  — which is every `intCoerce` parameter — from its input leg when emitting JSON
  Schema in INPUT mode, and drops a `default` attached to an outer wrapper, so
  `intCoerce(...).optional().default(N)` substituted N while telling the client
  nothing about it. `.prefault(N)` survives the emit; advertised defaults go from
  16 missing to 0.
- The 429 retry interceptor parsed `Retry-After` with a bare `parseInt`, so an
  RFC 7231 HTTP-date became `NaN` and `setTimeout` fired immediately: every retry
  landed inside the rate-limit window instead of after it, and a large
  delta-seconds value overflowed `setTimeout`'s 32-bit coercion the same way.
  `parseRetryAfterMs` accepts delta-seconds or a strict IMF-fixdate, validated by
  a `Date.UTC` round-trip so normalized or obsolete date forms are rejected
  rather than yielding a wrong delay, and clamps the result to a non-negative
  finite delay; an unparseable header falls back to exponential backoff. The 429
  branch has its first tests, which assert the delay itself under fake timers.
  Closes #31.
- Concurrent cold-start tool calls each found `sessionId` null and fired their own
  `POST /auth/login`, and concurrent 401s did the same through the re-auth
  interceptor. Both paths now share one memoized in-flight login promise, held per
  replaced session — `login()` takes an `expiredSessionId` and that argument
  changes its result, so callers replacing different sessions must not share a
  login. The memo stores the promise returned by `.finally()`, so a rejection
  reaches every awaiting caller instead of going unhandled, and it is cleared on
  settle — failure included — so a failed login never poisons it for later
  callers. Closes #39.
- Raised the `qs` and `fast-uri` override floors to 6.16.0 and 3.1.7. The CI audit
  gate had gone red with no change to this repo: four further `fast-uri`
  advisories extended its vulnerable range through 3.1.5 and two further `qs`
  advisories extended theirs through 6.15.3, so the existing pins no longer
  cleared the gate. `fast-uri` stays on the 3.x line, inside ajv's declared
  `^3.0.1`.
- **Corrected the documented Processing API version.** Earlier releases (see
  2.1.0 below) recorded the newer API as "Processing API v2" at `/processing/v2`.
  Verified against the live service: `/processing/v2` returns **404**, while
  `/processing/v1` answers and its OpenAPI document self-describes as
  "Transkribus Metagrapho API" 1.13.1. The request shape differs too — the live
  service requires `config.textRecognition.htrId`, not `config.modelId`.

### Security

- The Metagrapho client never attaches an upstream error as `cause` and never
  copies a response body into an error message; failures report fixed text plus
  the numeric HTTP status. The legacy client's sanitizer only discovers
  `sessionId` / `JSESSIONID`-shaped secrets, so an OIDC password, access token or
  refresh token **echoed back** in an error body would have survived into the MCP
  tool result and stderr. Covered by regression tests that check both
  `util.inspect(err, { depth: null })` and `JSON.stringify` — the former is the
  one that catches a response-body leak.
- A regression test now holds the login password to being scrubbed from a failed
  login error. The cookie-leak test only proved `JSESSIONID` was redacted;
  `scrubConfig` also drops `config.data` and `config.params`, the two request-side
  surfaces that carry the `pw=` form field, but nothing held it to that. The test
  seeds the password into both and checks the sentinel really was sent, so a clean
  result means redaction rather than absence. Part of #34.

### Known limitation

- 137 OPTIONAL numeric parameters still reject string-encoded numbers. An optional
  filter can be omitted, so the tool stays usable; several are counts, timestamps
  or floats that need per-parameter judgement rather than a mechanical sweep.

## [3.1.0] — 2026-08-20

### Added

- The publish workflow fails before `npm publish` when the GitHub Release tag
  and `package.json` version disagree. `check-versions.mjs` proved that
  `package.json` and `server.json` agreed with each other — it does not read
  `package-lock.json` in this repo — but nothing tied that version to the tag
  the release was cut from — so tagging
  `v1.9.0` on a commit reading `2.0.0` would have published 2.0.0 to npm and the
  MCP Registry while the GitHub Release — the artifact humans read — claimed
  otherwise, silently and on the irreversible side of the publish. Ported from
  lexware-mcp-server 5.2.0 (lexware #103).

### Changed

- The publish job runs on Node 24 (Active LTS) instead of Node 20. npm's Trusted
  Publishing prerequisite is two-part — npm 11.5.1+ **and** Node 22.14+ — and
  the job satisfied only the npm half, leaving the irreversible `npm publish`
  step one npm patch away from breaking if that floor starts being enforced. The
  CI *test* matrix stays on Node 20 + 22: it tracks `engines.node`, which is
  unchanged. Ported from lexware-mcp-server 5.2.0 (lexware #102).
- Raised the `@modelcontextprotocol/sdk` floor to `^1.30.0`, which declares
  `@hono/node-server: ^1.19.9 || ^2.0.5` where 1.29.0 declared only `^1.19.9`.
  A correctness alignment, not a security fix: the resolved tree already carried
  a patched `@hono/node-server`, and the production audit gate was green before
  and after. What it buys is that a resolver cannot fall back to an SDK whose
  range predates the widening. Ported from lexware-mcp-server 5.2.0 (lexware
  #81).

## [3.0.1] — 2026-08-20

Maintenance release. No API, tool, or behaviour change — the tool surface is
identical to 3.0.0.

### Security

- Clear rotted dependency **override pins** (#43, #46). The required CI gate
  `npm audit --audit-level=moderate --omit=dev` had gone red on `main` with 6
  vulnerabilities (3 high) without any repository change: two pins were correct
  when written and rotted in place as later advisories extended their ranges.
  Because branch protection is `strict`, this blocked the entire merge queue.
  - `fast-uri` `^3.1.2` → `^3.1.5` — advisory extended to 3.0.0–3.1.4 (host
    confusion via backslash authority delimiter / failed IDN canonicalization).
    Stays inside ajv's declared `^3.0.1`.
  - `hono` `^4.12.25` → `^4.12.34` — advisory extended to `<=4.12.33`.
  - `brace-expansion` `^5.0.6` → `^5.0.9` — advisory extended to 3.0.0–5.0.8.
  - `@hono/node-server` — **new** pin `^1.19.15`. The advisory is `<1.19.15`, so
    a patch bump inside the 1.x line clears it; no major-version move against
    the SDK's declared range is needed.
  - `ip-address` — **new** pin `^10.3.1` (advisory `<=10.3.0`: leading-zero
    octet and CIDR-suffix misparsing enabling SSRF / trust-boundary bypass),
    reached via `@modelcontextprotocol/sdk` → `express-rate-limit`.
  - `body-parser` — **new** pin `^2.3.0` (advisory 2.0.0–2.2.2).
  - `axios` needed no range change: the declared `^1.16.1` already permitted
    1.19.0, so the lockfile alone cleared GHSA-42h9-826w-cgv3 and nine siblings.

### Changed

- Bump `@modelcontextprotocol/sdk` 1.29.0 → 1.30.0, plus dev tooling —
  `vitest` 4.1.8 → 4.1.10, `eslint` 10.5.0 → 10.8.1, `typescript-eslint`
  8.61.0 → 8.67.0, `globals` 17.6.0 → 17.11.0 (#47).
- CI: `actions/setup-node` 6 → 7 (#42), `actions/checkout` 6 → 7 (#24).

### Tests

- `src/tests/overrides.test.ts` guarded only 3 of the 5 declared overrides, so
  deleting the `fast-uri` or `brace-expansion` line passed until the next
  lockfile regeneration — which is how the rot went unnoticed. `PINS` now covers
  all 8 pins, and a new assertion requires `PINS` and the `package.json`
  `overrides` block to have identical key sets, so an override added without a
  pin fails the suite instead of going silently unguarded. Each pin's rationale
  now sits on its own line rather than in a comment block that restated (and
  would rot alongside) every advisory range.

## [3.0.0] — 2026-07-17

### Removed

- **BREAKING:** Remove the `transkribus_auth_login` tool (#29). It was
  non-functional: `transkribusRequest` runs `ensureSession()` first (which
  already requires credentials), the tool sent `user`/`pw`/`otp` as URL query
  parameters instead of a form body (leaking them into access logs and never
  reaching the JAX-RS `@FormParam` endpoint), and it discarded the session it
  received. Authenticate via the `TRANSKRIBUS_USER` + `TRANSKRIBUS_PASSWORD`
  environment variables, or set `TRANSKRIBUS_SESSION_ID` directly. Tool count
  drops from 301 to 300.

### Security

- Redact secrets from `AxiosError` request/response **bodies** (#26). On a
  failed request the sanitizer now deletes `config.data` (the request body,
  which for a failed login carried the plaintext password) on every request,
  and value-redacts any session token it discovers in the response — across
  `response.data`, every `response.headers` value, `response.statusText`, and
  the error's own `message`/`stack`. Discovering the token from the response
  (rather than matching a known value) catches a freshly minted session that no
  prior value could predict. The wrapped error message is capped at 512
  characters so an unbounded error body can no longer become the message
  verbatim.
- Scrub `config.params` and any `config.url` query string from chained
  `AxiosError`s (#32). Complements the body scrub so user-supplied filters and
  search terms cannot leak through a serialized error regardless of channel.
- Add `pathSeg()` (percent-encoding) plus a `PathSegmentSchema` two-layer guard
  and apply both to every user-supplied string interpolated into a URL path —
  the `reportType`/`reportTime`/`jobImpl` admin segments and the model `type`
  segment across 14 model tools (#32). `encodeURIComponent` alone does not stop
  `..` traversal (it never escapes `.`, and the templates supply their own
  slashes), so the schema layer rejects `''`/`.`/`..`/`/`/whitespace before a
  URL is ever built.

### Fixed

- Stop the 401 re-authentication interceptor from recursing without bound when
  `/auth/login` itself responds 401 (#30). `login()` now posts through a
  dedicated axios instance that carries only the bounded 429 retry and no 401
  re-auth branch, so a 401 from the login endpoint can no longer re-enter the
  re-auth handler. A rate-limit exhaustion error now chains its cause instead
  of discarding the diagnostic.

## [2.1.2] — 2026-06-22

### Security

- Harden `wrapAxiosError` so the `JSESSIONID` session cookie can no longer leak
  through a chained/serialized error. `sanitizeAxiosError` now strips the request
  `Cookie` header, response `Set-Cookie` header, the raw `request._header` block,
  and `authorization`/`proxy-authorization`/`config.auth`/`proxy.auth` in place
  before the error is chained via `{ cause: err }`. Closed on every path: the normal
  request path, the 401 re-auth path (`sessionExpiredError`), and the initial-login
  failure path (`login()` now sanitizes its own `AxiosError`). New regression tests
  assert no leak under `util.inspect(err, { depth: null })` and `AxiosError.toJSON()`.
  Sibling of lexware #51. Resolves #23. No runtime or API behaviour change.

## [2.1.1] — 2026-06-20

### Security

- Bump the `hono` override to `^4.12.25` and add a `form-data` `^4.0.6`
  override to clear two HIGH advisories that started failing the
  `npm audit --audit-level=moderate --omit=dev` CI gate: `form-data` CRLF
  injection via unescaped multipart field/file names (GHSA-hmw2-7cc7-3qxx)
  and the `hono` `serve-static` path traversal et al. (`hono <= 4.12.24`).
  Dependency-only change; no runtime or API behaviour changes.

## [2.1.0] — 2026-06-13

### Added

- Read-only API-reference MCP Resource `reference://transkribus/api`
  (`text/markdown`), registered on the main server and all 7 split
  entry points so clients can pull the API quick-reference without a
  tool call (PR #17).

### Documentation

- Documented the legacy-only API scope: this server targets the legacy
  Transkribus TrpServer REST API; the newer Processing API v2 (OIDC,
  `/processing/v2`, `account.readcoop.eu`) is intentionally out of
  scope (PR #17). *(Superseded — see [Unreleased]: the live endpoint is
  `/processing/v1`, `/processing/v2` does not exist, and the API is now
  supported rather than out of scope.)*

## [2.0.3] — 2026-06-13

### Security

- Added `qs` (`^6.15.2`) and `hono` (`^4.12.21`) to the `package.json`
  `overrides` block, plus a two-layer regression test, clearing the
  `npm audit --omit=dev` CI gate (PR #14). `qs` reaches the production
  tree via `@modelcontextprotocol/sdk → express → body-parser → qs`, so
  `--omit=dev` cannot exclude it. The pins resolve qs 6.15.2
  (GHSA-q8mj-m7cp-5q26, `qs.stringify` DoS) and hono 4.12.25
  (GHSA-xrhx-7g5j-rcj5 et al.). No runtime behavior change.

### Changed

- Bumped the minor-and-patch dependency group in the lockfile
  (5 transitive updates) via Dependabot (PR #13). Lockfile-only — no
  `package.json` or runtime change.

## [2.0.2] — 2026-05-20

### Added

- Targeted contract tests locking in three load-bearing helpers
  (PR #10):
  - `formatResponse([…])` omits `structuredContent` (regression
    guard — the MCP SDK rejects arrays in `structuredContent`).
  - `formatResponse({…})` sets `structuredContent` for plain objects.
  - `wrapAxiosError(err)` does NOT leak `config.headers` into the
    rethrown message (cookie-leak guard from the prior 2.0.1 audit).
  - `tools/list` integration test proving `.optional()` filter
    parameters stay out of `required[]` under Zod 4.

### Fixed

- npm `overrides` block pins `fast-uri ^3.1.2` and
  `brace-expansion ^5.0.6` to clear high/moderate
  audit advisories that surfaced in transitive deps after the
  2026-05 dep refresh (PR #8). No runtime behavior change — both
  packages are dev-transitive.
- Aligned stale tool-count documentation: `package.json`
  description, `src/index.ts` collection comment, and `smoke.test.ts`
  test-name strings now consistently report 301 tools (127
  collection tools), matching the smoke assertion (PR #9).

### Changed

- Grouped minor+patch dep bump (PR #7): see the Dependabot PR for
  the exact diff. No behavior changes.

## [2.0.1] — 2026-05-07

### Changed

- Bumped `zod` from `^3.25.0` to `^4.4.3`. Migrated 23 `z.record(z.unknown())`
  call sites across `src/tools/*.ts` to the Zod-4 two-argument form
  `z.record(z.string(), z.unknown())`. This brings transkribus into
  line with `@lazyants/lexware-mcp-server` (also on Zod 4 since `2.0.1`).

### Fixed

- `intCoerce` schema preprocessor: cleared the Zod 4 `optin: "optional"`
  marker that Zod 4 sets on `z.preprocess` outputs. Without this fix,
  every required ID/page parameter wrapped by `intCoerce` would be
  silently dropped from the `tools/list` JSON Schema `required[]`
  array, leading MCP clients to omit the field at call time even
  though runtime validation still rejected the empty value.

### Notes

- Emitted JSON Schemas have small differences vs. Zod 3 because the
  MCP SDK now routes through Zod 4's native `toJSONSchema`: regular
  object schemas no longer carry `additionalProperties: false`, record
  schemas now emit `propertyNames`, and integer schemas now carry an
  explicit `maximum: 9007199254740991` (JS safe-integer ceiling). All
  three are non-semantic refinements — tool input shapes are unchanged.
- 301/301 tools still emit non-empty `description` strings under Zod 4 +
  MCP SDK `^1.29` (verified via the `tools/list` smoke-test recipe).

## [2.0.0] — 2026-05-07

### Changed

- **License relicensed from MIT to FSL-1.1-MIT.** Versions `1.x` remain
  available under MIT on npm; new versions ship under FSL-1.1-MIT.
- Adopted the Lazy Ants MCP hygiene baseline v2.0.0 — ESLint 10 flat config
  with `preserve-caught-error`, Vitest 4 with `dist/` excludes, TypeScript 6
  with explicit `types: ["node"]`, npm Trusted Publishing for releases.

### Added

- `npm run lint` and `npm run check-versions` scripts.
- `SECURITY.md` vulnerability-disclosure policy.
- Dependabot (weekly, grouped minor+patch) and a Node 20+22 CI matrix with
  audit and lint gates.
- `.nvmrc` pinning the contributor Node floor to 20.19.0.

### Fixed

- Chained `Error` cause (`{ cause: err }`) in re-throws inside
  `src/services/transkribus.ts` to preserve the original `AxiosError` /
  network details for downstream callers.

### Security

- Bumped `@modelcontextprotocol/sdk` to `^1.29.0` and `axios` to `^1.16.0`,
  closing the moderate-severity transitive CVE cluster reported during
  Q1–Q2 2026 (NO_PROXY bypass, prototype pollution gadgets, CRLF injection,
  header injection chain).

## [1.0.1] — 2025

### Added

- Initial release under MIT (`io.github.lazyants/transkribus` MCP Registry
  descriptor only; npm package version was `1.0.0`).

[6.1.1]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v6.1.1
[6.1.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v6.1.0
[6.0.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v6.0.0
[5.1.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v5.1.0
[5.0.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v5.0.0
[4.2.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v4.2.0
[4.1.1]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v4.1.1
[4.1.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v4.1.0
[4.0.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v4.0.0
[3.1.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v3.1.0
[3.0.1]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v3.0.1
[3.0.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v3.0.0
[2.1.2]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v2.1.2
[2.1.1]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v2.1.1
[2.1.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v2.1.0
[2.0.3]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v2.0.3
[2.0.2]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v2.0.2
[2.0.1]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v2.0.1
[2.0.0]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v2.0.0
[1.0.1]: https://github.com/lazyants/transkribus-mcp-server/releases/tag/v1.0.1
