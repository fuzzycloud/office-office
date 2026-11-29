---
governs:
  paths: []
  shapes: [decisions]
  verify: source
---

# Decisions

## 2026-10-17 — Keep unreleased implementation plans local

- **Context:** The user established this repository as public and requested implementation of the open backlog on one branch. Plans describe unreleased work.
- **Decision:** Ignore `docs/superpowers/`; public product and architecture documentation remain tracked. Source: `.gitignore`.
- **Rejected:** Publishing local implementation scratch plans.

## 2026-10-17 — Preserve the existing SQLite journal adapter

- **Context:** Katha replay and actor transactions already use rusqlite; the user explicitly accepted that driver after comparing SQLx migration options.
- **Decision:** Keep the schema-compatible `office-sqlite-journal` crate and caller-owned transaction. Source: `crates/sqlite-journal`, `apps/server/src/storage.rs`, `docs/architecture.md`.
- **Rejected:** A driver migration or account normalization as part of notification/conversation work.

## 2026-10-17 — Separate attention from activity and execution

- **Context:** The user needs task assignments, mentions and agent feedback visible without requiring an always-running AI process.
- **Decision:** Keep recipient notification cursor compatibility, add a separately versioned authorized activity feed, and let external watchers claim explicit requests. Source contract: `docs/notifications.md`, `docs/work-conversations.md`.
- **Rejected:** Running Hermes or a named supervisor persona inside Office Office; treating every comment as an execution request.

## Named async domain client — 2026-11-29

**Decision**: Keep ConnectRPC as the wire contract and expose a transport-injected, framework-independent TypeScript API of named async domain functions.
**Context**: UI callers need readable record operations without constructing protobuf messages or unpacking single-record envelopes. The UI overhaul should not couple that API to a rendering framework or browser globals.
**Placement**: Domain factories live in `apps/web/src/api/`, with a stable browser-facing `api.ts` export surface. Focused member/task reads use additive protobuf RPCs and actor handlers in `apps/server/src`.
**Constraints applied**: Preserve shared human/AI authorization, cookie/CSRF and session safety, generated clients, the actor/SQLite boundary and meaningful mutation receipts. Lists keep their pagination and UI caches remain in the query layer.
**Deferred**: The UI overhaul, framework migration and unrelated read endpoints remain separate milestone issues. No second backend or generated-client edits are introduced.
