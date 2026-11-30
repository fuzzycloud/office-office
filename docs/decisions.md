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

## Keep React for the workspace overhaul — 2026-11-29

**Decision**: Retain React for milestone 1. Solid 2 is a credible future option,
but does not pass this project's supported-dependency gate today. This closes
the migration-readiness evaluation in issue #29 with a no-go result.

**Context**: The owner invited reconsidering the UI framework during a complete
experience overhaul. Solid 2's async reactive graph and smaller primitive API
could simplify UI code. Core stability alone does not establish compatibility
with the routing, caching, forms, menus and tests this application needs.

**Evidence**: The npm registry's published `latest` versions were checked on
2026-11-29, separately from repository main-branch manifests:

| Area | Current application | Published candidate / readiness |
| --- | --- | --- |
| Rendering | React / React DOM 19.2.8 | `solid-js` 2.0.4 is stable; component lifecycle and reactive reads require a port. |
| Routing | `@tanstack/react-router` 1.170.45 | `@tanstack/solid-router` 1.170.43 declares `solid-js: ^1.9.10`. This does not support 2.x. |
| Server-state cache | `@tanstack/react-query` 5.101.4 | `@tanstack/solid-query` 5.108.4 declares `solid-js: ^1.6.0`. This does not support 2.x. |
| Forms / validation | `@tanstack/react-form` 1.33.3 and Valibot 1.4.2 | `@tanstack/solid-form` 1.33.6 declares `solid-js: ^1.9.9`. Valibot is reusable, but the form binding is not qualified for 2.x. |
| Floating menus / mentions | `@floating-ui/react` 0.27.20 | The current binding is React-specific. A Solid-compatible binding or DOM-based replacement needs separate accessibility and interaction validation. |
| Icons / accessible controls | `lucide-react` 1.58.0 and existing React components | Replace React bindings and port focus/dialog/keyboard behavior; no claim that all alternative libraries are incompatible. |
| Build / tests | Vite 8.2.0, TypeScript 7.0.2, React plugin and real-server Playwright scenarios | A Solid compiler/plugin configuration must be qualified with exact versions. Browser workflows, source links, drafts and session-boundary tests must remain green. |
| Data / domain API | ConnectRPC 2.1.2 and named async domain functions | Reusable through `createOfficeClient(transport)` without browser globals. A new JavaScript backend or server-functions boundary is unnecessary. |

**Deciding constraint**: Adopting Solid now would mean replacing or forcing the
existing TanStack integrations while also rebuilding every screen. That adds
unverified lifecycle, cache and form behavior to work whose primary objective
is a reliable daily UI. The milestone does not require a framework migration.

**Measured results and effort**: No Solid prototype or comparative performance
benchmark was run: the published-dependency gate failed first. No bundle-size,
latency or productivity improvement is claimed. Migration effort remains
unestimated; it includes all React components/routes, form and query bindings,
floating controls and critical workflow regression tests, not just JSX changes.
Do not bypass peer ranges, maintain framework forks or leave two permanent UIs.

**Placement and constraints applied**: Record the choice here and keep the
current frontend dependencies. Shared client modules remain framework independent;
Rust, SQLite, katha/kathputli and shared human/AI RPC authorization are unchanged.
The overhaul must fix and test actual workflows; a framework change would not
itself resolve the existing UI defects.

**Reconsider when**: A supported, published Solid 2 stack covers the required
capabilities without compatibility overrides, and a bounded real-RPC task
list/detail/edit prototype demonstrates enough maintainability or measured user
benefit to justify the port. That prototype must test deep links/history, forms,
keyboard/focus, cache refresh, failed optimistic writes, cancellation and account
switches. A go also needs a staged migration/rollback plan before shared
foundations are switched. Until then, proceed with the React overhaul.

Sources: [Solid release announcement](https://www.solidjs.com/blog/solid-2-0-the-long-hold/),
[Solid 2.0.4 metadata](https://registry.npmjs.org/solid-js/2.0.4),
[Solid Router metadata](https://registry.npmjs.org/@tanstack%2fsolid-router/1.170.43),
[Solid Query metadata](https://registry.npmjs.org/@tanstack%2fsolid-query/5.108.4),
[Solid Form metadata](https://registry.npmjs.org/@tanstack%2fsolid-form/1.33.6),
and `apps/web/package.json`. The peer-range evidence is dated, not a permanent
claim about the ecosystem.

## Workspace experience contract — 2026-11-29

**Decision**: Use the planned `docs/ux/workspace.md` specification and its static layout references as the acceptance contract for the complete UI overhaul.
**Context**: The owner requested compact, consistent screens and fast contextual workflows, with existing defects resolved within each screen's rework rather than a separate bug backlog.
**Placement**: The route/workflow inventory, interaction and theme rules, checklist, standalone diagrams and desktop/mobile previews live under `docs/ux` and are routed through the docs manifest.
**Constraints applied**: Preserve current capabilities, URLs, 35 themes, real RPC data, shared human/AI authorization, drafts, exact reviews, session safety and explicit external-action permissions. Static placeholders are labelled design diagrams, not sample office records.
**Deferred**: Runtime UI changes are delivered by #14–#26 and verified in #27. These references show intended light-theme layouts and do not claim implemented interactions or accessibility compliance.


## Shared React interface primitives — 2026-11-29

**Decision**: Build a small functional `ui/` layer over native dialog/button/input semantics, the installed Floating UI interactions and DaisyUI semantic styles.
**Context**: Custom record dialogs lacked focus containment and keyboard dismissal, the account menu lacked arrow navigation, and the social filters lacked roving selection. A shared foundation should repair those behaviors before the module rework.
**Placement**: `apps/web/src/ui/` contains Dialog, Menu, Tabs, Button, Field and feedback components. Shared font/geometry/theme tokens remain in `styles.css`; existing icons and avatars are reused.
**Constraints applied**: Keep React, all 35 themes, actual RPC data/receipts, draft and session safety, one-time secrets and existing revision-conflict behavior. Bundle the already pinned Noto Sans locally. Use real-server browser regressions, including held write responses, and a coarse-pointer check rather than markup-only assertions.
**Deferred**: Shell/navigation and each screen's layout/workflow migration remain #15–#21. Existing DaisyUI tables, badges and drawer styles remain the semantic foundation; no second component framework or automatic stale-write retry is added. Final cross-screen and accessibility acceptance remains #27.


## Workspace shell ownership — 2026-11-29

**Decision**: Extract a compact shell and command menu while keeping session recovery, permission-derived actions, the shared query cache and all RPC writes in App.
**Context**: The previous shell duplicated page identities and persistence banners, used button navigation and a checkbox/label mobile drawer, and had no discoverable command menu.
**Placement**: `apps/web/src/workspace/` owns typed section descriptors, presentational shell, command search and scoped styles. Root route recognition shares the section catalog; Settings links to the existing Roles URL.
**Constraints applied**: Keep every route, all role read capabilities, native links, validated source selectors and exact report revisions. Dialog overlays retain mounted module state and guard typing/IME shortcuts. Commands expose only existing authorized create callbacks; no record-global search or contextual task/report creation is invented.
**Deferred**: Full module filter URL serialization and screen layouts remain #16–#21. The shell preserves existing source/history and within-module context without adding a second private data cache or storing drafts in a registry. Cross-screen acceptance remains #27.


## Attention workflow ownership — 2026-11-29

**Decision**: Keep real attention, unread state and authorized activity separate, with exact notification links and revision-frozen response/conversation actions.
**Context**: Inbox paging and generic links lost request context; refreshing a discussion could silently change the source version used by a conversion or deletion.
**Placement**: `home/`, `notifications/` and the shared responsive `ui/ContextPanel`; focused `GetNotification` through the existing actor policy.
**Constraints applied**: Sender/recipient/current-Admin visibility, side-effect-free reads, exact report review revisions, draft retention, actual saved receipts and immutable conversion retries. Humans and AI keep the same RPC policy; handling requests does not execute work.
**Deferred**: Other module workflows, GitHub synchronization and final cross-screen acceptance remain separate milestone issues. No notification cursor, review authority or runtime boundary changes.

## Report and attachment workflow ownership — 2026-11-29

**Decision**: Keep paginated report metadata separate from exact body reads, and add a bodyless review-context read that shares the actor's stable-ID reviewer policy.
**Context**: Filtered metadata pages cannot establish whether selected historical content is current, and editor display names cannot establish reviewer eligibility. Review notes and mutation attempts must retain their observed revisions while reads refresh or the selected exact body loads.
**Placement**: `apps/web/src/reports/` owns the library, reader, editor, review controllers and plain drafts; `apps/web/src/files/` owns list/gallery, contextual details and attachment dialogs. The existing authenticated image and profile upload controls remain shared. Protobuf, RPC and MCP expose `GetReportReviewContext` and optional global metadata grouping through the same actor.
**Constraints applied**: Shared human/AI live authorization, stable request replay, revision-aware writes, confirmed receipts, local draft retention, explicit file limits and history-retaining soft deletion. No durability or event schema migration is needed. Report drafts omit protobuf message identity before reconstructing citation messages for writes.
**Deferred**: Historical file byte snapshots, object erasure, project isolation, external research execution and posting remain outside this change. The final cross-screen acceptance audit remains #27.


## Social scheduling and guarded save ownership — 2026-11-29

**Decision**: Keep Social URL/list/detail ownership in `social/Workspace`, editor drafts in a mounted feature controller, and timezone conversion in pure functions using pinned `@js-temporal/polyfill` 0.5.1. Add an optional observed revision to SavePost, retaining exact committed post receipts for guarded retry.
**Context**: Browser-zone scheduling shifted workspace wall times, and retrying a committed create after a lost response produced duplicate posts. Closing an editor also discarded unsaved work.
**Placement**: `apps/web/src/social/` owns the queue, schedule, details and editor; `apps/server/src/social.rs` owns guarded writes through the existing actor and journal. The named domain client preserves optional call options and rejects mismatched receipts.
**Constraints applied**: Freeze the workspace timezone per editor, preserve untouched instant precision, reject DST gaps and require explicit repeated-hour choices. Guarded create uses a stable UUID; positive guards replace the observed version. Original-actor exact-intent replay follows live authorization, remains event-free and survives newer edits and restart. Legacy omitted guards retain their existing semantics; journal history is normalized only in the loaded copy.
**Deferred**: Provider connection, OAuth, external publication and historical post body UI remain outside this change. Queue status is planning state, and Saved by is the last actor rather than an assigned owner. No provider success or execution is inferred.

## Preserve own-key browser receipts with a bounded cookie transition — 2026-11-30

**Decision**: An AI Admin rotating its own key in the browser receives a new
HttpOnly cookie through an authenticated browser adapter, using the same
rotation and exchange actor commands as other clients.

**Context**: Rotation invalidates the old key and its JWT immediately. Background
profile/inbox reads and delayed reads could erase the successful one-time key
receipt before it could be copied. Skipping the key-list refresh alone did not
prevent these real failures.

**Placement**: `browser_session.rs` derives the target from the authenticated AI
principal, rotates, exchanges and sets a cookie bounded by the exchanged token's
expiry and 15 minutes. `api/browser.ts` owns credential generations and suspends
protected transport during the transition; `api/browser-files.ts` uses the same
barrier. App owns session adoption, private caches and transient receipts. The
confirmed receipt survives a separately failed workspace refresh; an actual
role/account change suppresses privileged receipts.

**Constraints applied**: Live shared RPC/actor authorization, CSRF/origin checks,
strict explicit-Bearer precedence, no JWT in browser response bodies or storage,
no raw key secrets in QueryClient, and a recoverable human administrator. Human
login cookies retain their seven-day policy. No schema or database migration.

**Deferred**: Refresh tokens, password reset and per-session revocation are not
introduced. Lost rotation receipts cannot be recovered; another explicit rotation
replaces keys and is never an automatic retry.

## GitHub App connections and explicit external publishing grants — 2026-11-30

**Decision:** Use a GitHub App with selected repositories, scoped transient
installation tokens and server-only private files for App credentials. Admins
manage connections; future issue publishing separately requires an explicit
project/repository grant to an active member with project write permission.
Humans and AI use the same actor policy. A grant acknowledges repository ID,
visibility and exported title, description and state fields.

**Reason:** Project editing authority must not silently authorize an external
write or disclosure. Expected revisions, live provider verification and signed
installation lifecycle events retire stale authorization. Connection, audit
and delivery records use the existing atomic journal transaction; credentials
remain outside public metadata. Disconnect/reconnect requires deliberate new
grants. A default-off loopback test feature labels sample provider data and
rejects mode changes before grant/dispatch authorization.

**Deferred:** Issue mappings, inbound issue ingestion, outbound operation
receipts/idempotency and synchronization controls are separate milestone issues.
No live installation or completed synchronization is claimed by App setup.

## Visible record labels and summary hit areas — 2026-11-30

**Decision**: Keep each record title in one native button, with descriptive metadata outside its accessible name and a shared stretched hit area over the summary. Include visible initials in the account-menu trigger name.

**Context**: Accessibility scans found that title-only aria labels replaced longer visible button text, making voice-control labels disagree with what people could see. Moving metadata outside the button preserves concise names without shrinking the existing pointer target.

**Placement and constraints applied**: Module list components retain handlers, record identity and focus references; shared `office-summary` styles own the hit area and its focus outline. Semantic text colors and action content/surface pairs use the active theme to preserve contrast; flat button backgrounds keep that contrast measurable. Real-server keyboard, pointer, theme and visual tests verify the changes. Authentication, revision policy, SQLite and MCP remain unchanged.

**Deferred**: Assistive-hardware and cross-browser verification remain explicit acceptance limits; completing non-GitHub UI verification does not complete GitHub synchronization.
