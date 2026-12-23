# Vendored nsh-oauth2

Source: https://github.com/native-shell/nsh-oauth2 at commit
`75ae25463ac6184dee7323d38231a83d2ab46da7` (upstream PR #14, version 0.4.0).

License: Apache-2.0 (`LICENSE-APACHE`).

Changes from upstream: none beyond dropping `.github/` CI/release workflows,
`Cargo.lock`, `.gitignore` and `rust-toolchain.toml`, and adding a local
`.gitignore` for `target/` and `Cargo.lock` that NSH's checks generate. The commit already bumps
the crate to 0.4.0 and its NSH requirements to 0.10 (`nsh-core = "0.10"`,
`nsh-platform-ios/android = "0.10"`); for NSH 0.10.1 that was the only change
needed. For NSH 0.11.0 (task #96, 2026-12-23) the NSH requirement ranges in
`Cargo.toml` were raised from 0.10 to 0.11 (`nsh-core`,
`nsh-platform-ios/android` and the dev-dependencies `nsh-engine` /
`nsh-testing`); no source changes were needed — `cargo check --all-targets`
and `cargo test` (8 passed) are clean. The crate is consumed as a path
dependency (`"nsh-oauth2": { "path": "../../vendor/nsh-oauth2" }`) and pinned
by `nsh.lock` / Cargo.lock once the app crates are built. Remove this directory
and switch back to the crates.io release when a nsh-oauth2 release compatible
with NSH 0.11 is published.
