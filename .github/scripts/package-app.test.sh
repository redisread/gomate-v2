#!/usr/bin/env bash
set -euo pipefail

root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/bin"
cat > "$root/bin/pnpm" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$PNPM_LOG"
target=''
out=''
while (($#)); do
  case "$1" in
    --target) target="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    *) shift ;;
  esac
done
mkdir -p "$out"
case "$target" in
  android) printf apk > "$out/GoMate.apk" ;;
  linux) printf tarball > "$out/GoMate.tar.gz" ;;
  windows) printf zip > "$out/GoMate.zip" ;;
  ios|macos) mkdir -p "$out/GoMate.app"; printf bundle > "$out/GoMate.app/Info.plist" ;;
  *) exit 1 ;;
esac
MOCK
chmod +x "$root/bin/pnpm"

check_package() {
  local platform="$1" target="$2" expected="$3"
  local output="$root/$platform"
  mkdir -p "$output"
  PATH="$root/bin:$PATH" PNPM_LOG="$root/pnpm.log" \
    PLATFORM="$platform" TARGET="$target" PACKAGE='@gomate/test' \
    APP_VERSION='0.1.0-rc.1' APP_BUILD='42' OUTPUT_DIR="$output" \
    bash .github/scripts/package-app.sh
  test -s "$output/$expected"
  test -s "$output/$expected.sha256"
  (cd "$output" && if command -v sha256sum >/dev/null 2>&1; then sha256sum -c "$expected.sha256"; else shasum -a 256 -c "$expected.sha256"; fi)
}

check_package macos macos GoMate-macos.tar.gz
check_package linux linux GoMate-linux.tar.gz
check_package windows windows GoMate-windows.zip
check_package android android GoMate-android.apk
check_package ios ios GoMate-ios.tar.gz

grep -F -- '--app-version 0.1.0-rc.1 --build 42' "$root/pnpm.log"
printf 'package app tests passed\n'
