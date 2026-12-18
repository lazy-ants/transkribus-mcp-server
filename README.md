# transkribus-mcp-server

[![Tests](https://github.com/lazyants/transkribus-mcp-server/actions/workflows/test.yml/badge.svg)](https://github.com/lazyants/transkribus-mcp-server/actions/workflows/test.yml)

MCP server for the [Transkribus REST API](https://transkribus.eu/). Manage collections, documents, HTR/OCR recognition, models, and more through the Model Context Protocol.

**282 tools** across 24 resource domains, with 9 entry points so you can pick the right server for your MCP client's tool limit.

> **API scope:** This server covers **four** Transkribus APIs:
>
> - the **legacy TrpServer REST API** (`https://transkribus.eu/TrpServer/rest`), session-based, or with an [OAuth2 access token](#trpserver-oauth2-access-token-opt-in) you supply — 272 tools;
> - the **Processing API**, OIDC bearer auth via `account.readcoop.eu` — 6 `transkribus_processing_*` tools on the default Metagrapho v1 backend (`https://transkribus.eu/processing/v1`) or the optional Developer Platform v2 beta (`https://api-staging.transkribus.org/v2`);
> - the **Credits API** (`https://api-credit.transkribus.org`), same OIDC bearer — 1 read-only tool, `transkribus_credit_preview_costs`, which previews how a job would draw credits from the team, scholar and top-up pools;
> - the **Dataset API** (`https://api-dataset.transkribus.org`), same OIDC bearer — 3 read-only `transkribus_dataset_*` tools that look up dataset and version IDs for model filters.
>
> v2 requires explicit selection. Its [published OpenAPI](https://api-staging.transkribus.org/v2/openapi.json) names a staging server; production v2 availability has not been confirmed. Both backends take `config.textRecognition.htrId`.

## Installation

```bash
npm install -g @lazyants/transkribus-mcp-server
```

Or run directly:

```bash
npx @lazyants/transkribus-mcp-server
```

## Configuration

By default, TrpServer uses session-based authentication; an
[OAuth2 access token](#trpserver-oauth2-access-token-opt-in) is the opt-in alternative.
Session credentials are resolved in this order, per value:

1. **OS keyring** (recommended — nothing is written to a config file in clear text)
2. **Environment variable** (`TRANSKRIBUS_USER` + `TRANSKRIBUS_PASSWORD`, or `TRANSKRIBUS_SESSION_ID`)

Either a user name and password (the server logs in and manages the session) or
a session id you already hold. A session id takes precedence when both are
available; it expires, so a user name and password is the better choice for a
long-running setup — and is what lets the server re-authenticate after a 401.

The keyring is never required: if it is unavailable — a headless Linux box with
no Secret Service, an unsupported platform, an install with `--omit=optional` —
or if it does not answer within 5 seconds, the server falls back to the
environment.

### Store the credentials in the OS keyring

Three entries under one service name, `transkribus-mcp` by default:
`user`, `password` and `session-id` (store only what you use).

> [!IMPORTANT]
> The commands below read the value from an interactive prompt rather than
> taking it as an argument, so it never lands in your shell history, in a
> command line, or in the launch environment of another process. Avoid pasting a
> password directly onto the command line.

#### macOS

Omitting the value after `-w` makes `security` prompt for it:

```bash
security add-generic-password -s "transkribus-mcp" -a "user" -w
security add-generic-password -s "transkribus-mcp" -a "password" -w
```

> [!NOTE]
> A login-keychain item belongs to the program that created it. The first time
> the server reads an item created by `security`, macOS shows a "…wants to use
> your confidential information stored in transkribus-mcp" dialog — choose
> **Always Allow** and it will not ask again. Until that is granted the read
> cannot complete: the server waits 5 seconds, then falls back to the
> environment variables, so a server started where nobody can answer the dialog
> behaves as if the keyring were empty rather than hanging.
>
> To avoid the dialog entirely, write the entry from the same Node.js runtime
> that will read it. The value is piped in on standard input, so it appears
> neither in a command line nor in a process environment (`ps -E` shows those).
> The prompt below is plain POSIX, so it behaves the same in `zsh` and `bash`:
>
> ```bash
> npm install -g @lazyants/transkribus-mcp-server   # the keyring module ships with it
> cd "$(npm root -g)/@lazyants/transkribus-mcp-server"
> printf 'Transkribus password: ' >&2; stty -echo; IFS= read -r TK_SECRET; stty echo; printf '\n' >&2
> printf '%s' "$TK_SECRET" | node -e '
>   const { Entry } = require("@napi-rs/keyring");
>   let value = "";
>   process.stdin.setEncoding("utf8");
>   process.stdin.on("data", (chunk) => { value += chunk; });
>   process.stdin.on("end", () => {
>     new Entry("transkribus-mcp", "password").setPassword(value);
>     console.log("stored");
>   });
> '
> unset TK_SECRET
> ```
>
> Repeat with `"user"` in place of `"password"`. A different Node.js
> installation later (a `nvm` switch, say) is a different program to the
> keychain, so the dialog can appear once more for it.

#### Windows (PowerShell)

`cmdkey` can only take the value as a command-line argument, which exposes it in
the process list. Read it from a hidden prompt instead and write it straight into
Windows Credential Manager via `CredWrite`. The credential's target name is
`<account>.<service>` — `user.transkribus-mcp` and `password.transkribus-mcp`
for the default service — which is exactly what the server reads back:

```powershell
Add-Type -Namespace TranskribusKeyring -Name Native -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct CREDENTIAL {
    public uint Flags;
    public uint Type;
    [MarshalAs(UnmanagedType.LPWStr)] public string TargetName;
    [MarshalAs(UnmanagedType.LPWStr)] public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize;
    public IntPtr CredentialBlob;
    public uint Persist;
    public uint AttributeCount;
    public IntPtr Attributes;
    [MarshalAs(UnmanagedType.LPWStr)] public string TargetAlias;
    [MarshalAs(UnmanagedType.LPWStr)] public string UserName;
}
[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
public static extern bool CredWriteW(ref CREDENTIAL credential, uint flags);
'@

function Set-TranskribusCredential {
    param([Parameter(Mandatory)][string]$Account, [Parameter(Mandatory)][string]$Prompt)
    $secure = Read-Host -AsSecureString $Prompt
    $blob = [Runtime.InteropServices.Marshal]::SecureStringToCoTaskMemUnicode($secure)
    try {
        $cred = New-Object TranskribusKeyring.Native+CREDENTIAL
        $cred.Type = 1                                  # CRED_TYPE_GENERIC
        $cred.Persist = 2                               # CRED_PERSIST_LOCAL_MACHINE
        $cred.TargetName = "$Account.transkribus-mcp"   # "<account>.<service>"
        $cred.UserName = $Account
        $cred.CredentialBlob = $blob
        $cred.CredentialBlobSize = $secure.Length * 2   # UTF-16 bytes, no terminator
        if (-not [TranskribusKeyring.Native]::CredWriteW([ref]$cred, 0)) {
            throw "CredWrite failed (Win32 error $([Runtime.InteropServices.Marshal]::GetLastWin32Error()))"
        }
        Write-Host "Stored '$Account' in Windows Credential Manager."
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeCoTaskMemUnicode($blob)
        $secure.Dispose()
        Remove-Variable secure, blob
    }
}

Set-TranskribusCredential -Account 'user' -Prompt 'Transkribus user (e-mail)'
Set-TranskribusCredential -Account 'password' -Prompt 'Transkribus password'
```

> Using a custom `TRANSKRIBUS_KEYRING_SERVICE` (e.g. `acme`)? Set `TargetName` to
> `user.acme` / `password.acme` to match — the server looks each value up under
> `<account>.<service>`.

#### Linux

```bash
secret-tool store --label="Transkribus user" service transkribus-mcp username user
secret-tool store --label="Transkribus password" service transkribus-mcp username password
# (each prompts for the value)
```

Once stored, MCP config files need no credentials at all.

### Use environment variables instead

```bash
export TRANSKRIBUS_USER=your-email@example.com
export TRANSKRIBUS_PASSWORD=your-password
```

Or, with a session you already hold:

```bash
export TRANSKRIBUS_SESSION_ID=your-session-id
```

### Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `TRANSKRIBUS_USER` | — | Account e-mail; used when the keyring has no `user` entry for the configured service |
| `TRANSKRIBUS_PASSWORD` | — | Account password; used when the keyring has no `password` entry |
| `TRANSKRIBUS_SESSION_ID` | — | An existing session id; used when the keyring has no `session-id` entry |
| `TRANSKRIBUS_KEYRING_SERVICE` | `transkribus-mcp` | Keyring service name. Override to connect to several Transkribus accounts at once — run one server instance per account, each with its own service name |
| `TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN` | — | An OAuth2 access token for TrpServer; while set, it replaces the session for every TrpServer request (see below) |

### TrpServer OAuth2 access token (opt-in)

TrpServer also accepts a READ-COOP OAuth2 access token; its OpenAPI marks
`POST /auth/login` as deprecated. To use a token you already hold:

```bash
export TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN=your-access-token
```

While it is set, every TrpServer request sends `Authorization: Bearer <token>` to
`https://transkribus.eu` and nothing else: no session cookie and no `/auth/login`. The
keyring, `TRANSKRIBUS_USER`/`TRANSKRIBUS_PASSWORD` and `TRANSKRIBUS_SESSION_ID` are not used
for TrpServer. A redirect to any other origin drops the header. When TrpServer rejects the token
(invalid or expired), the tool fails with an error naming this variable; the server does not fall
back to legacy login. The value is trimmed; an empty or whitespace-only value counts as unset,
and a value containing spaces or characters outside printable ASCII is refused before any request. The
Processing, Credits and Dataset APIs are not affected: they keep using `TRANSKRIBUS_ACCESS_TOKEN`
or the user name and password.

Get a token as described in the vendor's [Authentication guide](https://docs.transkribus.org/start/auth)
(password grant, client `processing-api-client`). **The server does not refresh it.** Such a
token was valid for 5 minutes when measured (`expires_in: 300`, 2026-12-13); after that, tools
fail until you restart the server with a new token. For a long-running setup, use a user name and
password instead.

### Processing, Credits and Dataset API credentials

The `transkribus_processing_*` tools, `transkribus_credit_preview_costs` and the
`transkribus_dataset_*` tools talk to
services with a different auth scheme. They exchange `TRANSKRIBUS_USER` +
`TRANSKRIBUS_PASSWORD` for an OIDC bearer token (READCOOP SSO password grant, client
`processing-api-client`) and refresh it automatically. `TRANSKRIBUS_SESSION_ID` does not
apply to them. They read the account from the environment variables only, never from the
OS keyring: if your credentials are in the keyring, also set `TRANSKRIBUS_USER` and
`TRANSKRIBUS_PASSWORD` (or `TRANSKRIBUS_ACCESS_TOKEN`) in the server's `env` to use them.

Two optional overrides:

```bash
export TRANSKRIBUS_ACCESS_TOKEN=your-bearer-token       # skip the token exchange entirely
export TRANSKRIBUS_PROCESSING_CLIENT_ID=custom-client   # non-default OIDC client
```

### Previewing a job's credit cost

`transkribus_credit_preview_costs` calls `GET /costs` on the Credits API and returns the
vendor's breakdown across the team, scholar and top-up pools unchanged. Pass
`nrOfPages`, `modelType`, `provider` and `docType` (`0` or `1`); the Credits API
documents no value list for `modelType` and `provider`. Passing both `colId` and
`modelId` can enable the collection-aware legacy pricing; `source` in the response, when
present, says which path answered (`legacy`, `local` or `local-fallback`). `credits`
restricts the pool to `USER_ONLY` or `COLLECTION_ONLY`; leave it out for the upstream
default. The preview spends no credits, and the server calls no other Credits API route.

### Dataset discovery

Three read-only tools look up the dataset and version IDs that model discovery can filter by.
They call the fixed host `https://api-dataset.transkribus.org` with the OIDC credentials above
and return the vendor response unchanged; the
[published OpenAPI](https://docs.transkribus.org/specs/dataset-api.json) documents no response
schema for these routes.

| Tool | Route | Input |
|---|---|---|
| `transkribus_dataset_list` | `GET /v1/datasets` | — |
| `transkribus_dataset_list_versions` | `GET /v1/datasets/{id}/versions` | `datasetId` |
| `transkribus_dataset_get_splits` | `GET /v1/datasets/{id}/versions/{vid}/splits` | `datasetId`, `datasetVersionId` |

Pass each ID to these tools exactly as the Dataset API returns it. To find models trained on a
dataset version, give the IDs to `transkribus_model_get_by_type`, for example
`{ "type": "text", "datasetId": 42, "datasetVersionId": 7 }`. On the TrpServer side those two
filters are positive int32 integers, so only positive numeric IDs apply; a non-numeric dataset
ID such as `model_12` (the Dataset API's name for a model's own training data) cannot be passed
to them.

On 2026-12-13 the Dataset host answered HTTP 503 to every request, so these tools have been
verified against the published contract only, not against the live service.

### Processing input and result formats

These apply to both Processing backends and follow the published
[Transkribus API 2.0.0 document](https://docs.transkribus.org/specs/transkribus-api.json).

- **Image**: `image.base64` takes base64 data with or without a `data:` URI prefix: JPEG, PNG,
  TIFF, BMP or JPEG 2000, up to 20 MB without the prefix. `image.imageUrl` takes the address of
  a publicly reachable image instead. The Transkribus documentation
  [no longer lists image URLs](https://docs.transkribus.org/changelog), but on 2026-12-18 both
  live services still named the field in their own contract, and v1 accepted a submission with it
  (no text recognition was run). Use base64 for anything that must keep working.
- **Full result**: pass `content: "full"` to `transkribus_processing_get_status` or
  `transkribus_processing_longpoll` to get `content` as lossless `page-full/1` JSON
  (`PageFullContent`): tables with their cells, non-text and nested regions, region types,
  confidence values, reading order, page size and metadata. Without it, the response is unchanged.
- **Layout input**: `content` on `transkribus_processing_submit_image` takes the standard regions
  and lines, or a `page-full/1` result of an earlier job on the same image. The API limits that
  input to 5 MB, 4000 regions, 2500 cells per table, 5000 lines per region, 200 words per line and
  20 TextEquivs, and answers HTTP 400 when a rule is broken. That includes some of its own
  results, for example one with negative coordinates.
- **Line detection**: `config.lineDetection` takes `modelId`, `minimalBaselineLength`,
  `baselineAccuracyThreshold`, `maxDistForMerging` and `numTextRegions`. The API no longer allows
  `textRegionClusteringType`, so a call that passes it is refused before a job is submitted.

### Processing jobs

Both Processing backends take the job's `processId` as a positive integer, a numeric
string or the job's UUID. Terminal statuses are `FINISHED`, `FAILED` and `CANCELLED`.

Submission and status results preserve the API fields and add `terminal`,
`pollingAvailable`, and `linksByRel`. Links are indexed by their stable `rel`
values, such as `self`, `status`, `longpoll`, `result`, and `page-result`;
display titles do not affect behavior. An absent `longpoll` relation stops
polling availability, and terminal states always stop it. Link URLs are returned
as data; the server requests only the selected backend's documented paths.

- `transkribus_processing_longpoll`: pass `processId` and optionally `interval`
  (an int32 number of milliseconds) and `content: "full"`. The call returns the observed job
  with `timedOut: false`; inspect `terminal` because HTTP 200 may contain a
  nonterminal status change. HTTP 408 or the 45-second local deadline returns
  `{ processId, timedOut: true, terminal: null }`, so callers may retry without
  treating a timeout as a completed job.
- `transkribus_processing_get_result_zip`: pass `processId` to download a finished
  job's archive. The result includes `filename`, `mimeType: "application/zip"`,
  `encoding: "base64"`, `byteLength`, and `data`; decode `data` as base64 and
  save it under `filename`. Downloads are limited to 20 MiB, checked for ZIP
  MIME type and signature, and do not follow redirects. HTTP 404 means no result is available.

### Optional Processing v2 beta

Set `TRANSKRIBUS_PROCESSING_BACKEND=v2` in the MCP server's environment before
starting it. The default is `v1`; invalid values fail configuration. v2 uses
the documented staging host `https://api-staging.transkribus.org/v2`, with the
same tools and OIDC credentials as v1. Despite the host name,
[jobs there are real and use credits](https://docs.transkribus.org/changelog). This selection affects
the Processing tools in both the full server and `transkribus-mcp-processing`.

v2 keeps results for 24 hours after completion. The v1 contract does not state how long
results are kept.

The [job guide](https://docs.transkribus.org/processing/how-jobs-work)
describes lifecycle, links, and retention; the [compatibility guide](https://docs.transkribus.org/compatibility)
documents the Developer Platform's existing `/v2/processes` contract.

## Retiring: text recognition on stored documents

Transkribus is [retiring text recognition on documents stored in a collection](https://docs.transkribus.org/compatibility#text-recognition-on-stored-documents):
TrHtr recognition (`POST /recognition/{collId}/{modelId}/trhtr`) and PyLaia decoding
(`POST /pylaia/{collId}/{modelId}/recognition`). Two tools send these requests:
`transkribus_recog_run_trhtr` and `transkribus_pylaia_recognize`. Their titles and
descriptions mark them as retiring. No retirement date has been announced, and the live
TrpServer API still serves both, so the tools keep their names, inputs and requests.
Do not build new automations on them.

For new work, use the [single-image Processing workflow](https://docs.transkribus.org/processing/text-recognition)
through the `transkribus_processing_*` tools (in the full server and
`transkribus-mcp-processing`). It works differently from stored-document recognition:

- You submit one image per job, as base64 or a public URL, and get the result back as
  PAGE or ALTO XML.
- The result is not written to a stored collection page. Saving it to a page is a
  separate step.
- v1 stays the default backend, and v2 stays opt-in (see above).

The server never reroutes a stored-document call to Processing and never resubmits a
request on its own, because each submission can consume credits.

The retirement covers only this recognition. Collections, documents with upload and
export, layout analysis, models including PyLaia model training, and search stay on the
REST API.

## Entry Points

| Command | Domains | Tools |
|---|---|---|
| `transkribus-mcp-server` | All 24 domains | 282 |
| `transkribus-mcp-collections` | Auth, Collections (core/docs/pages/users/crowd/editdecl/credits/stats/labels/activity/tags) | 119 |
| `transkribus-mcp-admin` | Auth, Admin, Credits, Uploads, Labels, Files, System, Root | 58 |
| `transkribus-mcp-transcription` | Auth, Recognition, Layout Analysis, PyLaia, P2PaLA, DU | 45 |
| `transkribus-mcp-users` | Auth, Users, Crowdsourcing, eLearning | 29 |
| `transkribus-mcp-models` | Auth, Models, Datasets | 21 |
| `transkribus-mcp-jobs` | Auth, Jobs, Actions | 19 |
| `transkribus-mcp-search` | Auth, Search, KWS | 15 |
| `transkribus-mcp-processing` | Processing — no legacy auth tools | 6 |

Use split servers to reduce context size — pick only the splits you need.

## Uploading a document

To ingest a document, use this three-step flow:

1. `transkribus_upload_create_structure` — give it `collId`, a `title`, and a `pages` array of
   `{ fileName, pageNr }` (one entry per page image you are about to send). Returns an upload with
   an `uploadId`.
2. `transkribus_upload_page` — call once per page with the `uploadId` and `imagePath` (a path to a
   local image file), optionally `pageXmlPath` for an existing PAGE XML transcript.
3. `transkribus_upload_get_status` — poll with the `uploadId` until the document appears in the
   collection.

These upload tools ship in the full `transkribus-mcp-server` and in the `transkribus-mcp-admin`
split — not in `transkribus-mcp-collections`.

### Uploading a PDF

`transkribus_coll_create_doc_from_pdf` creates a document from a local PDF in one call. Give it
`collId` and `pdfFilePath` (a path to a local PDF file), and optionally a `title` and
`doDeleteImportSource`. The file must start with the `%PDF-` header; anything else is refused
before a request is sent. The tool returns the API's response unchanged. It ships in the full
`transkribus-mcp-server` and in the `transkribus-mcp-collections` split — not in
`transkribus-mcp-admin`.

You can still convert the PDF to page images yourself and use the three-step flow above, for
example to control the image format or resolution.

## Claude Code

Add to `~/.claude/settings.json`. With the credentials in the OS keyring under
the default service name (recommended), no `env` key is needed:

```json
{
  "mcpServers": {
    "transkribus": {
      "command": "npx",
      "args": ["-y", "@lazyants/transkribus-mcp-server"]
    }
  }
}
```

Or use split servers (pick the splits you need):

```json
{
  "mcpServers": {
    "transkribus-collections": {
      "command": "npx",
      "args": ["-y", "-p", "@lazyants/transkribus-mcp-server", "transkribus-mcp-collections"]
    },
    "transkribus-transcription": {
      "command": "npx",
      "args": ["-y", "-p", "@lazyants/transkribus-mcp-server", "transkribus-mcp-transcription"]
    }
  }
}
```

Two Transkribus accounts at once — one instance per account, each pointed at its
own keyring service name:

```json
{
  "mcpServers": {
    "transkribus-team-a": {
      "command": "npx",
      "args": ["-y", "@lazyants/transkribus-mcp-server"],
      "env": { "TRANSKRIBUS_KEYRING_SERVICE": "transkribus-team-a" }
    },
    "transkribus-team-b": {
      "command": "npx",
      "args": ["-y", "@lazyants/transkribus-mcp-server"],
      "env": { "TRANSKRIBUS_KEYRING_SERVICE": "transkribus-team-b" }
    }
  }
}
```

Without a keyring, pass the credentials in `env` instead:

```json
{
  "mcpServers": {
    "transkribus": {
      "command": "npx",
      "args": ["-y", "@lazyants/transkribus-mcp-server"],
      "env": {
        "TRANSKRIBUS_USER": "your-email@example.com",
        "TRANSKRIBUS_PASSWORD": "your-password"
      }
    }
  }
}
```

## Claude Desktop

Add to `claude_desktop_config.json`. With the credentials in the OS keyring
(recommended — assumes the default service name `transkribus-mcp`):

```json
{
  "mcpServers": {
    "transkribus": {
      "command": "npx",
      "args": ["-y", "@lazyants/transkribus-mcp-server"]
    }
  }
}
```

Without a keyring:

```json
{
  "mcpServers": {
    "transkribus": {
      "command": "npx",
      "args": ["-y", "@lazyants/transkribus-mcp-server"],
      "env": {
        "TRANSKRIBUS_USER": "your-email@example.com",
        "TRANSKRIBUS_PASSWORD": "your-password"
      }
    }
  }
}
```

## Security

- **Use the OS keyring** to keep your password out of config files and shell history entirely (see [Configuration](#configuration))
- **Never commit your credentials** to version control
- Session IDs expire — prefer a user name and password for long-running setups; a session id alone cannot be renewed after a 401
- A `TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN` acts with the permissions it was issued with until it expires; keep it out of shared config files and shell history like a password

## Disclaimer

This is an unofficial MCP server for Transkribus. The authors are not affiliated with READ-COOP SCE. Use at your own risk.

## Releasing

Releases ship via the GitHub Release event. Maintainer flow:

1. Bump the version in `package.json`, `package-lock.json`, and `server.json` (`npm version <x.y.z> --no-git-tag-version` updates the first two together). `npm run check-versions` **hard-fails** unless `package.json#/version` and `server.json#/packages[0].version` agree. `server.json#/version` is checked loosely: it must be present, and it only fails when it *regresses* below `packages[0].version` — a value left behind at the previous release passes with a `WARN:` line and exit 0. The script does **not** look at `package-lock.json` or `CHANGELOG.md` at all, so read its output rather than trusting its exit code.
2. Update `CHANGELOG.md`.
3. Commit, and **merge the version bump to `main` before creating the release**. Then create the tag yourself, on a SHA you have checked, and only then create the release from it:

   ```bash
   V=X.Y.Z && PR=<release-pr-number> &&
     SHA="$(gh pr view "$PR" --json mergeCommit -q .mergeCommit.oid)" && test -n "$SHA" &&
     git fetch origin main && git merge-base --is-ancestor "$SHA" origin/main &&
     PKG="$(git show "$SHA:package.json")" &&
     test "$(printf '%s' "$PKG" | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).version')" = "$V" &&
     CL="$(git show "$SHA:CHANGELOG.md")" &&
     printf '%s\n' "$CL" | awk -v v="$V" 'index($0,"## ["v"]")==1{f=1;next} /^## \[/{f=0} /^\[[0-9]+\.[0-9]+\.[0-9]+\]:/{f=0} f' > "/tmp/notes-v$V.md" &&
     grep -q '[^[:space:]]' "/tmp/notes-v$V.md" &&
     git tag -a "v$V" "$SHA" -m "v$V" &&
     git push origin "v$V" &&
     gh release create "v$V" --verify-tag --notes-file "/tmp/notes-v$V.md"
   ```

   **The failure this prevents:** with no existing tag, `gh release create vX.Y.Z` places one on the **tip of the default branch**. Run it while the bump is still on a release branch and it tags the *previous* release's commit; the workflow then publishes whatever version it finds in that commit's `package.json`, producing a `vX.Y.Z` GitHub Release that silently republishes the old version. The publish workflow now refuses to continue when `GITHUB_REF_NAME` is not `v<package.json version>`, so that exact scenario fails before `npm publish` rather than silently republishing. The sequence above is still required, and guards a case the workflow cannot: the workflow guard only runs once a release already exists, and it passes for any commit carrying the right version — so it catches a *mis-tagged* release, not the *wrong commit* being tagged.

   Each element is load-bearing:

   - **`gh pr view … .mergeCommit.oid`** names the release PR's own squash commit. Do not substitute `git rev-parse origin/main`: that is merely whatever sits on `main` at the moment you look, so an unrelated merge landing in the gap gets tagged and shipped instead. `gh` exits 0 and prints nothing for an unmerged PR, hence the explicit `test -n`.
   - **The `&&` chain** stops at the first failure instead of falling through to the irreversible step. Both `git show` calls are assigned to a variable rather than piped directly, so their exit status is actually checked — a pipeline reports only its *last* command's status unless `pipefail` is set, which is not assumed here.
   - **`git merge-base --is-ancestor`** proves the commit is reachable from `main`. Mere existence is not enough: a commit can be present locally because another branch was fetched, and if its version files happen to match it would otherwise pass every remaining check.
   - **The version test reads `package.json` out of the target commit**, not the working tree — which would still show the right version while `$SHA` pointed elsewhere.
   - **The `awk`** lifts that version's section out of the commit's `CHANGELOG.md` for `--notes-file`. Without it the release body is whatever `--notes-from-tag` finds in the annotation — here the literal string `vX.Y.Z`, a poor release note for any version and a misleading one for a release carrying a breaking change. It stops at the next `## [` heading *or* at the first link-reference definition, because the oldest entry has no heading after it and would otherwise swallow the whole link-reference block. `grep -q` rather than `test -s` guards the result: a section empty apart from its blank line still produces a one-byte file, which `test -s` accepts.
   - **`--verify-tag`** makes `gh` abort rather than invent a tag if the push did not land — the guard against the tip-of-default-branch fallback described above.

   If `gh release create` fails after the tag is already pushed, do not rerun the whole block; it will stop at `git tag`, which is correct. Rerun only the final command.
4. The `Publish to npm + MCP Registry` workflow runs automatically: it `npm publish`es with provenance, polls the registry until the tarball is available, then pushes the matching `server.json` to the MCP Registry via `mcp-publisher`.

The workflow skips `npm publish` cleanly if the version is already on npm (cutover guard for releases that were partially published manually).

### npm authentication

Publishing uses **npm Trusted Publishing**: the workflow's GitHub OIDC token (`id-token: write`) is exchanged for a one-shot publish token at runtime. No `NPM_TOKEN` secret needs to live in the repo.

The binding is configured in the npm web UI (package → Trusted Publishers): provider `GitHub Actions`, organization `lazyants`, repository `transkribus-mcp-server`, workflow `publish-registry.yml`.

## License

[FSL-1.1-MIT](LICENSE) — see [LICENSE](LICENSE) for the full terms. Versions `1.x` remain MIT-licensed.
