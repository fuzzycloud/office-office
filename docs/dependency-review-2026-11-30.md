# Dependency security review — 2026-11-30

This dated snapshot records the dependency audit before and after the November
30 updates. It is not a standing release guarantee. Audit evidence was saved to
`/tmp/office41-rust-before.json`, `/tmp/office41-rust-after.json`,
`/tmp/office41-pnpm-before.json`, and `/tmp/office41-pnpm-after.json`.

The audit commands were `cargo audit --json` (cargo-audit 0.23.0) and
`pnpm audit --json` (pnpm 12.6.0). RustSec was refreshed to
[advisory-db commit 05e4504](https://github.com/RustSec/advisory-db/tree/05e4504a7e156a2c313ce29dd5b4c15cd76ce1dc);
the after scan used that same database snapshot. The
post-update audit runs exited 0. No build or test result is implied by this
dependency review.

## Rust dependency audit

| Family and use | Before | Findings in the before report | After |
| --- | --- | --- | --- |
| SQLite C library | `rusqlite 0.37.0`, `libsqlite3-sys 0.35.0` | `libsqlite3-sys` via bundled C SQLite: [RUSTSEC-2026-0459 / CVE-2026-119375](https://rustsec.org/advisories/RUSTSEC-2026-0459.html). | `rusqlite 0.41.1`, `libsqlite3-sys 0.39.1`; no reported vulnerability. |
| MCP server SDK | `rmcp 3.3.0` | OAuth client SSRF filter: [RUSTSEC-2026-0457](https://rustsec.org/advisories/RUSTSEC-2026-0457.html); unbounded Streamable HTTP client response buffering: [RUSTSEC-2026-0462](https://rustsec.org/advisories/RUSTSEC-2026-0462.html); unbounded Streamable HTTP server tool-schema cache: [RUSTSEC-2026-0461](https://rustsec.org/advisories/RUSTSEC-2026-0461.html). | `rmcp 3.9.0`; no reported vulnerability. |
| Zstandard | `zstd 0.13.3` and `0.14.2`; `zstd-safe 7.3.0` and `8.1.0`; `zstd-sys 2.1.1+zstd.1.5.7` | Stream reuse leakage: [RUSTSEC-2026-0391](https://rustsec.org/advisories/RUSTSEC-2026-0391.html); seekable decompression length and uninitialized-memory issues: [RUSTSEC-2026-0398](https://rustsec.org/advisories/RUSTSEC-2026-0398.html), [RUSTSEC-2026-0403](https://rustsec.org/advisories/RUSTSEC-2026-0403.html); WebAssembly allocator-shim corruption: [RUSTSEC-2026-0410](https://rustsec.org/advisories/RUSTSEC-2026-0410.html). The before report also listed unsound `zstd-safe` APIs under [RUSTSEC-2026-0395](https://rustsec.org/advisories/RUSTSEC-2026-0395.html), [0396](https://rustsec.org/advisories/RUSTSEC-2026-0396.html), [0397](https://rustsec.org/advisories/RUSTSEC-2026-0397.html), [0399](https://rustsec.org/advisories/RUSTSEC-2026-0399.html), [0400](https://rustsec.org/advisories/RUSTSEC-2026-0400.html), [0401](https://rustsec.org/advisories/RUSTSEC-2026-0401.html), [0402](https://rustsec.org/advisories/RUSTSEC-2026-0402.html), [0404](https://rustsec.org/advisories/RUSTSEC-2026-0404.html), [0405](https://rustsec.org/advisories/RUSTSEC-2026-0405.html), and [0406](https://rustsec.org/advisories/RUSTSEC-2026-0406.html). | `zstd 0.13.4` and `0.14.3`; `zstd-safe 7.4.2` and `8.4.0`; `zstd-sys 2.2.0+zstd.1.6.0`; no reported vulnerability or unsound warning. |
| Tokio I/O | `tokio 1.53.2` | `AsyncFd` constructor I/O-safety warning: [RUSTSEC-2026-0386](https://rustsec.org/advisories/RUSTSEC-2026-0386.html). | `tokio 1.53.3`; no reported warning. |
| rustix xattr | `rustix 1.1.5` | Zero-length xattr buffer initialization issue: [RUSTSEC-2026-0486](https://rustsec.org/advisories/RUSTSEC-2026-0486.html). | `rustix 1.1.6`; no reported warning. |
| Chrono maintenance | `chrono 0.4.45` | Unmaintained notice [RUSTSEC-2026-0543](https://rustsec.org/advisories/RUSTSEC-2026-0543.html). | Remains `chrono 0.4.45`; no patched version is listed by the advisory, so the warning remains. |

The before report contained 11 vulnerable package/advisory pairs across eight
unique advisory IDs, plus 23 unsoundness/maintenance warnings. The after report reports no
Rust vulnerabilities or unsound warnings; the sole remaining warning is
Chrono's unmaintained status.

## JavaScript dependency audit

The before `pnpm audit --json` report had eight findings: six on Vite `8.2.0`
and two on Seroval `1.6.9`. The after report has zero advisories.

- Vite launch-editor argument escaping, command-flag interpretation, and
  Windows existence-check bypass: [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv),
  [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw),
  [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm).
- Vite custom-middleware cross-origin script execution and filesystem disclosures:
  [GHSA-9jrq-w75r-8gcw](https://github.com/advisories/GHSA-9jrq-w75r-8gcw),
  [GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22),
  [GHSA-vfpm-58rq-9qcg](https://github.com/advisories/GHSA-vfpm-58rq-9qcg).
- Seroval typed-array constructor code injection and RegExp-source script injection:
  [GHSA-f86p-h4j2-7qgj](https://github.com/advisories/GHSA-f86p-h4j2-7qgj),
  [GHSA-9wx9-5pv9-3349](https://github.com/advisories/GHSA-9wx9-5pv9-3349).

The lockfile now resolves Vite `8.2.4` and Seroval `1.6.11`; the explicit
Seroval override is declared in `pnpm-workspace.yaml` and recorded in `pnpm-lock.yaml` and applies through the
compatible parent ranges. Vite findings were development-tool paths; Seroval
also appeared in production dependency paths.

## Source exposure and remaining limits

- `apps/server/src/storage.rs::Storage::open` and `Storage::append` use
  rusqlite for durable records and private state. The helper
  `crates/sqlite-journal/src/lib.rs` owns event-table creation, replay reads,
  and event appends. This is the production SQLite path, not an unused lockfile
  edge.
- `apps/server/src/main.rs::main` mounts `mcp::router`; `apps/server/src/mcp.rs`
  uses RMCP's Streamable HTTP server and `ServerHandler` implementation at
  `/mcp`. `apps/server/Cargo.toml` sets `default-features = false` and enables
  `server` plus `transport-streamable-http-server`; RMCP OAuth and client
  features are not selected. The package-level OAuth/client advisories were
  therefore not the active app path, while the server schema-cache advisory
  was relevant to the selected server transport.
- ConnectRPC is declared with its default features enabled. Those defaults
  include zstd and streaming; its default compression registry accepts zstd.
  The audited zstd stack comes through ConnectRPC/async-compression, not Katha,
  SQLite storage, or the configured image formats.
- Tokio's `net` feature is required for the server listener and ConnectRPC
  transport. No app source calls `AsyncFd` directly, but the Tokio net feature
  brings that API into the selected platform build; Tokio was updated rather
  than disabling networking.
- rustix is reached through `tempfile`, which is a dev-dependency in both Rust
  crates and is used for isolated database/file tests. It was not a production
  server dependency path; the lockfile was still updated to the patched release.
- Chrono remains a direct `office-server` dependency and is also required by
  Katha, RMCP, and Schemars. App uses include date/timestamp validation, event
  timestamps, browser-session expiry, GitHub token expiry, and sample-data
  dates. There is no patched release for the unmaintained notice. No audit
  ignore or warning suppression was added. Replacing the date/time framework
  across the application and its upstream dependencies is deferred as a
  separately reviewed compatibility change, rather than folded into this
  focused advisory update.

## MCP and storage compatibility

Both Rust crates use the same exact `rusqlite 0.41.1` release, so server and
journal helper APIs share the same `Connection` and `Transaction` types and one
native SQLite library. No schema, credential-table or journal-format migration
is introduced. WAL configuration, caller-owned transactions and replay remain
application responsibilities covered by the existing persistence tests.

The RMCP upgrade requires renaming the deprecated `ServerInfo` alias to
`ServerConfig`; both represent the same initialization-result type. The
application retains its host/origin checks, explicit bearer/AI-key policy,
existing tool handlers, and the SDK's `stateless_protocol_metadata_required =
false` default. The pinned SDK's standard JSON/SSE media negotiation is verified
through the existing MCP request tests. These tagged sources document the API:
[RMCP 3.9 model](https://github.com/modelcontextprotocol/rust-sdk/blob/rmcp-v3.9.0/crates/rmcp/src/model.rs),
[RMCP 3.9 transport](https://github.com/modelcontextprotocol/rust-sdk/blob/rmcp-v3.9.0/crates/rmcp/src/transport/streamable_http_server/tower.rs),
and [rusqlite 0.41.1 manifest](https://github.com/rusqlite/rusqlite/blob/v0.41.1/Cargo.toml).

## Regression coverage to retain

The dependency updates do not replace application behavior checks. Preserve
these existing tests when evaluating future dependency changes:

- Compressed HTTP RPC compatibility: `tests/e2e/dependency-compatibility.spec.ts`
  sends real gzip and Zstandard requests and verifies live AI authorization and
  credential revocation both before and after a durable restart.
- MCP authentication, host/origin protection, roles, and key revocation:
  `apps/server/src/mcp.rs` tests `requires_request_bearer_and_rejects_browser_origin`,
  `lists_reads_checks_role_and_revocation`, and
  `ai_admin_can_create_and_rotate_member_keys_through_mcp`.
- RPC and browser authentication: `apps/server/tests/rpc.rs` tests
  `current_role_permissions_are_checked_after_jwt_issue` and
  `tampered_jwt_is_rejected`; `apps/server/tests/browser_session.rs` covers
  CSRF, bearer precedence, and live role/status checks.
- Persistence and recovery: `apps/server/tests/persistence.rs` tests restart
  replay, credential revocation, and single-writer behavior; `apps/server/src/storage.rs`
  rejects unknown schema and malformed journal data; `apps/server/src/lib.rs`
  tests failed-transaction rollback and credential-free public event replay.

This document records audit state only. It does not claim builds, test suites,
release checks, or a production deployment passed.
