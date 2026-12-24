#!/usr/bin/env bash
# Run only in the protected API job. Never log Wrangler's temporary download URL.
set -euo pipefail
umask 077
: "${D1_BACKUP_RECIPIENT:?Configure production age recipient}"
: "${CLOUDFLARE_API_TOKEN:?Configure production D1_BACKUP_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?Missing Cloudflare account}"
[[ $D1_BACKUP_RECIPIENT =~ ^age1[a-z0-9]+$ ]] || { echo 'Invalid age recipient'; exit 1; }
d1() { pnpm --dir apps/api exec wrangler d1 "$@"; }
db=gomate-v2-db
pending=$(NO_COLOR=1 d1 migrations list "$db" --remote)
if ! grep -Fq 'No migrations to apply!' <<< "$pending"; then
  echo '::error::Pending or unknown D1 migrations. Apply separately with approval before retrying.'
  exit 1
fi
bookmark=$(d1 time-travel info "$db" --json | jq -er '.bookmark | select(test("^[0-9A-Za-z_-]+$"))')
mkdir "$RUNNER_TEMP/backup"
pipe="$RUNNER_TEMP/export.fifo"
mkfifo "$pipe"
trap 'rm -f "$pipe"; if [[ -n ${reader:-} ]]; then kill "$reader" 2>/dev/null || true; fi' EXIT
file="$RUNNER_TEMP/backup/$bookmark.sql.age"
# Wrangler needs an output path. A FIFO keeps SQL off disk, even on failure.
age -r "$D1_BACKUP_RECIPIENT" < "$pipe" > "$file" &
reader=$!
if ! d1 export "$db" --remote --output "$pipe" --skip-confirmation >/dev/null 2>&1; then
  echo '::error::D1 export failed. Check the backup credential and export permissions.'
  exit 1
fi
wait "$reader"
reader=''
# Reject empty or truncated exports (a valid schema is larger than the age header).
[[ $(wc -c < "$file") -gt 2048 ]] || { echo '::error::Empty or incomplete backup'; exit 1; }
printf 'bookmark=%s\n' "$bookmark" >> "$GITHUB_OUTPUT"
printf 'Encrypted D1 backup. Bookmark `%s`\n' "$bookmark" >> "$GITHUB_STEP_SUMMARY"
