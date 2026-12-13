#!/usr/bin/env bash
# Build the server and run the offline wire smoke for #107 against dist/entry-admin.js.
# Run from the repository root: bash docs/_attachments/issue-107-credits-cost-preview/smoke.sh
set -euo pipefail
export GIT_PAGER=cat PAGER=cat
echo "$ git log -1 --oneline"; git log -1 --oneline
echo "$ npm run build"; npm run build --silent
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
echo "$ node docs/_attachments/issue-107-credits-cost-preview/smoke-wire.mjs dist/entry-admin.js <tmp>"
node docs/_attachments/issue-107-credits-cost-preview/smoke-wire.mjs dist/entry-admin.js "$scratch" < /dev/null
