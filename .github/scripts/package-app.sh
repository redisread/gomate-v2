#!/usr/bin/env bash
# Build one unsigned app target and normalize it to one release asset.
set -euo pipefail

: "${PLATFORM:?PLATFORM is required}"
: "${TARGET:?TARGET is required}"
: "${PACKAGE:?PACKAGE is required}"
: "${APP_VERSION:?APP_VERSION is required}"
: "${APP_BUILD:?APP_BUILD is required}"
OUTPUT_DIR="${OUTPUT_DIR:-$PWD/package-assets}"

mkdir -p "$OUTPUT_DIR"
raw="$PWD/.gomate-app-$PLATFORM"
rm -rf "$raw"
trap 'rm -rf "$raw"' EXIT
mkdir -p "$raw"

pnpm --filter "$PACKAGE" exec nsh package \
  --target "$TARGET" \
  --app-version "$APP_VERSION" \
  --build "$APP_BUILD" \
  --out "$raw"

first_file() {
  local pattern="$1"
  find "$raw" -maxdepth 1 -type f -name "$pattern" -print -quit
}

first_directory() {
  local pattern="$1"
  find "$raw" -maxdepth 1 -type d -name "$pattern" -print -quit
}

checksum() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$@"
  else
    shasum -a 256 "$@"
  fi
}

asset=""
case "$PLATFORM" in
  android)
    asset="$OUTPUT_DIR/GoMate-android.apk"
    source="$(first_file '*.apk')"
    [[ -n "$source" ]] || { echo 'Android package was not produced' >&2; exit 1; }
    cp "$source" "$asset"
    ;;
  linux)
    asset="$OUTPUT_DIR/GoMate-linux.tar.gz"
    source="$(first_file '*.tar.gz')"
    if [[ -n "$source" ]]; then
      cp "$source" "$asset"
    else
      tar -czf "$asset" -C "$raw" .
    fi
    ;;
  windows)
    asset="$OUTPUT_DIR/GoMate-windows.zip"
    source="$(first_file '*.zip')"
    [[ -n "$source" ]] || { echo 'Windows package was not produced' >&2; exit 1; }
    cp "$source" "$asset"
    ;;
  ios|macos)
    asset="$OUTPUT_DIR/GoMate-$PLATFORM.tar.gz"
    source="$(first_directory '*.app')"
    [[ -n "$source" ]] || { echo "$PLATFORM app bundle was not produced" >&2; exit 1; }
    tar -czf "$asset" -C "$(dirname "$source")" "$(basename "$source")"
    ;;
  *)
    echo "Unsupported platform: $PLATFORM" >&2
    exit 1
    ;;
esac

[[ -s "$asset" ]] || { echo "Empty package: $asset" >&2; exit 1; }
(cd "$OUTPUT_DIR" && checksum "$(basename "$asset")" > "$(basename "$asset").sha256")
printf 'Created %s\n' "$asset"
