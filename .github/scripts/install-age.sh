#!/usr/bin/env bash
set -euo pipefail
# Ubuntu's distribution package can predate support for age1pq recipients.
file="$RUNNER_TEMP/age.tar.gz"
curl -fsSL --retry 3 https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz -o "$file"
printf '%s  %s\n' 63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd "$file" | sha256sum -c -
tar xzf "$file" -C "$RUNNER_TEMP" age/age age/age-keygen
echo "$RUNNER_TEMP/age" >> "$GITHUB_PATH"
