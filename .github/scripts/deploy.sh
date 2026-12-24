#!/usr/bin/env bash
set -euo pipefail
[[ $(git rev-parse HEAD) == "$RELEASE_COMMIT" ]]
case "$COMPONENT" in
  api) pnpm --filter @gomate/api exec wrangler deploy --config wrangler.jsonc \
      --var "RELEASE_VERSION:$RELEASE_VERSION" --var "RELEASE_COMMIT:$RELEASE_COMMIT" ;;
  web) pnpm --filter @gomate/web exec wrangler deploy --config wrangler.jsonc ;;
  *) exit 1 ;;
esac
