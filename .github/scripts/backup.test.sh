#!/usr/bin/env bash
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export PATH="$root:$PATH" CLOUDFLARE_API_TOKEN=test CLOUDFLARE_ACCOUNT_ID=test
export GITHUB_OUTPUT="$root/output" GITHUB_STEP_SUMMARY="$root/summary"
cat > "$root/pnpm" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$6" in
  migrations) if [[ $MODE == pending ]]; then echo 0005.sql; else echo '✅ No migrations to apply!'; fi ;;
  time-travel) echo '{"bookmark":"000001-000002-test"}' ;;
  export)
    [[ $MODE != pending && $MODE != export-failure && -p ${10} ]]
    printf 'fake SQL %.0s' {1..1000} > "${10}"
    echo 'temporary-url-must-not-appear' ;;
  *) exit 1 ;;
esac
MOCK
chmod +x "$root/pnpm"
# Exercise the pinned binary with a transient key. Never use a real database.
age-keygen -o "$root/key" 2>/dev/null
D1_BACKUP_RECIPIENT=$(age-keygen -y "$root/key")
export D1_BACKUP_RECIPIENT
for mode in pending export-failure success; do
  export RUNNER_TEMP="$root/$mode" MODE="$mode"
  mkdir "$RUNNER_TEMP"
  if bash .github/scripts/backup.sh > "$root/log"; then
    [[ $mode == success ]]
    file="$RUNNER_TEMP/backup/000001-000002-test.sql.age"
    grep -q '^bookmark=000001-000002-test$' "$GITHUB_OUTPUT"
    if grep -q 'temporary-url' "$root/log"; then exit 1; fi
    if grep -q 'fake SQL' "$file"; then exit 1; fi
    if [[ -f $root/key ]]; then
      [[ $(age -d -i "$root/key" "$file") == "$(printf 'fake SQL %.0s' {1..1000})" ]]
    fi
  else
    [[ $mode != success && ! -s $GITHUB_OUTPUT ]]
  fi
  [[ ! -e $RUNNER_TEMP/export.fifo ]]
done
