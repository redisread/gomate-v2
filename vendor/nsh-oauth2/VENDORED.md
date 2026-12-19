# Vendored nsh-oauth2

Source: https://github.com/native-shell/nsh-oauth2 at commit
`75ae25463ac6184dee7323d38231a83d2ab46da7` (upstream PR #14, version 0.4.0).

License: Apache-2.0 (`LICENSE-APACHE`).

Changes from upstream: none beyond dropping `.github/` CI/release workflows,
`Cargo.lock`, `.gitignore` and `rust-toolchain.toml`, and adding a local
`.gitignore` for `target/` and `Cargo.lock` that NSH's checks generate. The commit already bumps
the crate to 0.4.0 and its NSH requirements to 0.10 (`nsh-core = "0.10"`,
`nsh-platform-ios/android = "0.10"`), which is the only change needed for NSH
0.10.1. The crate is consumed as a path dependency
(`"nsh-oauth2": { "path": "../../vendor/nsh-oauth2" }`) and pinned by
`nsh.lock` / Cargo.lock once the app crates are built. Remove this directory
and switch back to the crates.io release when nsh-oauth2 0.4.0 is published.
