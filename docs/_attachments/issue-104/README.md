# #104 — TrpServer OAuth2 bearer evidence

Both probes run from the repository root. Neither prints a token, a password or a field value.

- `probe-bearer-contract.mjs` — unauthenticated, no credentials read or sent. Run 2026-12-13
  against TrpServer 4.70.0-SNAPSHOT. The live OpenAPI declares `oAuth2AuthCode` (authorization
  code flow, READ-COOP token URL) as global security and marks `POST /auth/login` deprecated. A
  request with no credentials and one with an invalid Bearer both get 401 with a Tomcat
  `text/html` page and no `WWW-Authenticate` header. Recording: `probe-bearer-contract.cast`;
  plain text: `probe-bearer-contract.txt`.
- `probe-live-bearer.mjs` — read-only, with `TRANSKRIBUS_USER` and `TRANSKRIBUS_PASSWORD` set.
  Run 2026-12-13 with a normal account. The documented password grant (client
  `processing-api-client`) returned a token with `expires_in=300`. `GET /auth/details` and
  `GET /collections/list` with only that Bearer header returned 200 and no `Set-Cookie`; a
  tampered token returned 401. So TrpServer accepts a READ-COOP access token without a session
  cookie, and such a token lasts five minutes. Recording: `probe-live-bearer.cast`; plain text:
  `probe-live-bearer.txt`.
