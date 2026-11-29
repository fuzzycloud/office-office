---
governs:
  paths: [apps/web/**]
  shapes: [ux]
  verify: ask
status: planned
---

# Workspace experience specification

This is the design and workflow contract for milestone 1, established by issue
#13. It describes the intended experience; it is not a claim that the migration
has shipped. The current architecture and authorization rules still apply.

## Purpose

Office Office is a shared daily workspace for people and AI members. A person
should be able to find the work needing attention, understand its context and
complete an action without losing their place. Customers, projects, research,
files and the social queue use one interaction vocabulary.

The direction is quiet, compact and readable: stable navigation, useful rows,
clear typography, contextual details and fast keyboard actions. Retain Office
Office's own name and identity. Product screens explain office work rather than
the implementation underneath it.

Targets, strategy and pricing remain wanted product scope. This milestone does
not invent those implementations, metrics, live social adapters or agent runs.

## Reviewable layout references

Open [the standalone diagrams](mockups.html) in a browser or review the images
below. These are static, light-theme design diagrams, not a running application.
Controls are illustrative and labels such as "Task title" describe structure;
no office records, connections or successful actions are represented as real.
The production components must implement the interaction and theme requirements
in this document rather than copy the mockup's fixed reference colours.

| View | Desktop | 390px mobile |
| --- | --- | --- |
| Shell and task list | [Image](images/shell-list-desktop.png) | [Image](images/shell-list-mobile.png) |
| Project board | [Image](images/task-board-desktop.png) | [Image](images/task-board-mobile.png) |
| Task list and contextual detail | [Image](images/task-detail-desktop.png) | [Image](images/task-detail-mobile.png) |
| Attention and request detail | [Image](images/attention-desktop.png) | [Image](images/attention-mobile.png) |

![Task list with contextual detail at desktop width](images/task-detail-desktop.png)

At mobile width the selected detail takes the content area. Closing it returns
to the previous list/scroll/selection rather than stacking two competing work
areas. Navigation uses a compact menu, and board columns scroll inside their
own region. The reference images were rendered and inspected at desktop and
390px widths; this is layout review, not evidence of implemented interactions
or assistive-technology compliance. Those checks belong to #14–#27.

## Navigation and layout

- Desktop: a 224px workspace sidebar, a 48px section header and a flexible content
  area. Keep the workspace switch/account entry predictable; place Settings at
  the foot. Primary sections remain Home, Notifications, Projects, Customers,
  Team, Reports, Files and Social queue. Roles remain reachable from Settings
  and their existing URL. The bell remains a shortcut to personal attention.
- Preserve `/`, `/notifications`, `/projects`, `/customers`, `/team`, `/reports`,
  `/files`, `/social`, `/roles` and `/settings`. Direct entry, trailing-slash
  normalization, reload, browser history and return-to-section after login work.
- A section header holds its title, relevant view tabs and one primary action.
  A second toolbar holds scoped search/filter/sort controls. Do not repeat page
  titles in a hero, card and table header or show infrastructure banners on
  every page. Put persistence/integration details in relevant settings/status.
- Use lists for scanning records and boards for moving tasks through columns.
  The selected record opens alongside its list when space allows. At widths
  below 1100px, details use an accessible full-height overlay or dedicated
  content view; preserve the list's filters, scroll and selected record.
- At 720px and below, the sidebar becomes a labelled navigation sheet. Filter
  controls wrap or move into a labelled filter sheet; task boards scroll inside
  their own region, never the entire page. No horizontal overflow at 390px.
- Desktop rows are at least 40px high; touch actions are at least 44px in each
  dimension. A compact visual control can have a larger hit target. Inline
  actions also appear on focus and are never hover-only.

## Visual foundations

Use the existing locally available Noto Sans family for the application, including
reports, with a system sans fallback. Three weights suffice: 400, 600 and 700.
Use 13px metadata, 14px controls/rows, 16px reading text and 20–24px page titles.
Reading content has a comfortable line height and a maximum width near 72ch.

The reference light palette is surface `#ffffff`, quiet surface `#f7f8fa`,
content `#202126`, secondary content `#656a73`, divider `#e6e8eb` and primary
`#5653df`. These are design references, not literal colours to repeat in
components. Implement through daisyUI semantic tokens (`base-*`, `primary`,
`success`, `warning`, `error`, `info`) and preserve all 35 workspace theme choices.
Selected, focus, disabled and validation states must remain distinguishable in
each theme. Use text/icons as well as colour for status and errors.

Use a 4px spacing scale, 6px control corners and 10px overlay corners. Dividers
group related records; cards are for a meaningful contained unit, not every
field. Shadows distinguish overlays from the document. No decorative gradients,
constant animated entrances or oversized metric tiles are needed.

Lucide SVG icons keep a consistent 16–18px stroke/size. An icon-only button has an
accessible name and a tooltip; decorative icons are hidden from assistive
technology. Respect reduced motion. Focus rings remain visible in every theme.

## Shared interactions

### Finding and opening work

- Search is labelled with its actual scope, such as "Search board tasks". It
  filters only authorized records actually queried. Do not imply a global search
  if only the current collection is searched. Server pagination and totals are
  preserved; client filtering must not claim to search unloaded pages.
- A command menu initially supports section navigation and supported quick
  creation. `Mod+K` opens it; Escape closes it and returns focus. Do not intercept
  typing, IME composition or browser shortcuts. Every command has a visible UI
  route. Quick creation checks required project/board context and permissions.
- Persist meaningful view/filter/selection state in typed, validated URL search
  parameters where practical. Preserve existing `sourceKind`, `sourceId` and
  exact `revision` selectors. Malformed/missing sources get a useful recovery
  state without breaking the section or exposing unauthorized records.
- Opening or closing detail does not clear a search, change the current board
  or lose scroll. Back/forward restores the prior selection. A selected record
  has a stable source link usable by another authorized member.

### Writing and feedback

- Use specific action names: "Create task", "Save changes", "Request review",
  "Rotate key". A pending action disables accidental duplicate submission and
  clearly names the work underway. Do not dismiss a form before a save succeeds.
- Show field errors beside the field and a summary when multiple fields fail.
  A server/revision failure keeps the user's draft. Offer retry or reload with
  clear consequences. A stale draft is never silently overwritten.
- Inline edits use the same validation, pending and error rules as full forms.
  Escape cancels the edit; Enter saves single-line fields. Multiline text keeps
  Enter for a newline and exposes a visible save control.
- Destructive changes explain their actual effect. File deletion is soft
  deletion, not a promise of erased bytes/history. External publication and
  credential changes are explicit actions with their own authorization.
- Key issuance is a dedicated one-time receipt. Do not put secrets in ordinary
  lists, notifications, URLs, copied source links or activity descriptions.
- Loading skeletons describe a pending read. Empty states distinguish no data,
  no filter matches and no permission. Failed reads show a retry action rather
  than zero counts that look like successful results. Success feedback refers
  only to a committed server result; uncertainty remains visibly uncertain.

### Keyboard, focus and touch

- Use native links for navigation, buttons for actions, labelled inputs and
  semantic tables/lists. Tab order follows the visible hierarchy.
- Dialogs have a title, focus containment, an accessible close action and focus
  return to the opener. Long content scrolls while primary actions remain
  reachable; avoid nesting modal dialogs where an inline step can work.
- Drag-and-drop has an equivalent labelled move action usable by keyboard and
  touch. Announce pending, success and failure politely without interrupting
  typing. Do not use motion as the sole status signal.
- Unsaved form state is scoped to its record. Switching project/board context
  must not submit a draft into a different parent. Explain a destructive draft
  discard; preserve drafts after network/validation failures.

## Route and capability inventory

| Area and current entry | Destination and required flows | Rework issue / existing coverage |
| --- | --- | --- |
| Setup/login at `/` or a protected URL | Bootstrap the first human admin; opt into labelled samples or keep an empty office; login; recover cookie session; logout; return to original section. | #21; onboarding, cookie-sessions, resilience, routing |
| Home `/` | Real pending work, useful project entry points and recent authorized activity; meaningful empty next actions. Counts come from actual authorized data. | #17; onboarding, notifications, work-conversations |
| Projects `/projects` | Project create/edit/status/customer/owner; multiple boards and custom columns; list/board switch; task search/owner/priority filters; create/edit/move task; preserve parent context. | #16; boards, board-drafts, routing, mobile |
| Task detail | Description, owner, priority, due date, linked research/files and distinct activity/discussion; keyboard close/focus return; source deep link; create/edit/soft-delete comments. | #16; boards, composer, reply-intent, mobile |
| Project discussion | Messages/replies with stable member mentions, references and response intent; eligible edit/delete; convert message to one linked task retaining the exact source revision. | #17; work-conversations, notification-repair |
| Notifications `/notifications` and header bell | Personal unread and unresolved attention, inbox/outbox, sender requests, read/handle/dismiss/claim/result states and source navigation. Activity is a separate feed with its own paging. | #17; notifications, work-conversations, notification-repair |
| Customers `/customers` | List/search; create/edit contact, company, email, status, owner and notes; meaningful project association. | #18; onboarding, routing, api |
| Team `/team` | Human/AI identity, status/role/profile; admin member create/edit and one-time AI key receipt; stage teammate avatar changes until save. | #18; onboarding, api, profile, gallery, session-boundaries |
| Reports `/reports` | Paginated metadata list/search/status/project; read full report on demand; edit/conflict/reload; new recurring edition; safe body/source rendering; exact revision links. | #19; reports, routing, work-conversations |
| Report review | Request designated review of an exact revision; approve/request changes/cancel under role rules; keep decision history and supersede obsolete pending requests. | #19; work-conversations, reports |
| Files `/files` | Files/gallery; authenticated upload/download/soft-delete; previews, retry, category/project/search filters and lazy images; own-profile reuse or scoped copy in profile picker. | #19; files, gallery, profile |
| Social queue `/social` | Draft create/edit; connected/disconnected channel state; queue/schedule and review status; workspace timezone editing preserves the saved instant. Do not imply a live published result. | #20; onboarding, social-time |
| Roles `/roles` | Server-owned fixed role matrix, readable module permissions and human/AI parity; existing URL retained. | #21; api, onboarding |
| Settings `/settings` | Workspace name/timezone/theme; own bio/avatar including Viewers; key list/rotate/revoke under admin policy; account/logout. | #21; profile, mobile, session-boundaries, cookie-sessions |
| Record dialogs and key receipt | Shared create/edit pending/error/draft handling; identity kind immutable; self edits cannot elevate roles; recoverable human administrator remains. | #14/#18/#21; api, onboarding, profile, session-boundaries |
| Unknown route/source | A useful missing-page/record state and working return action; no silent redirect to unrelated work. | #15/#27; routing, boards |
| GitHub project settings/task details | Selected repository, explicit sync permission and field mapping; linked issue, last sync, pending/failure/conflict and authorized recovery. | #22–#26; added with the integration |

The inventory is grounded in current source and browser scenarios. Test names
describe coverage, not proof that a redesigned implementation is correct.

## Attention and conversation semantics

Unread and unresolved are different states. Reading a request must not handle or
cancel it. Keep notifications separate from activity and expose only records the
current principal can see. Stable member IDs, reply IDs and exact file/report
references survive editing and navigation.

FYI mentions and ordinary replies are informational by default. "Request response"
is an explicit recipient action; preview the intended recipients and verify the
saved record/emitted receipt. Retry verification without reposting a committed
comment. Duplicate names require explicit identity selection; typed display-name
text is not a structured mention. Comments, assignments and board moves never
implicitly launch an agent or grant permission to publish externally.

## Data and authorization

Use named domain functions from the shared client; protobuf construction belongs
in that boundary. Preserve server errors, revisions, pagination and mutation
receipts. The query layer owns cache invalidation. Focused record reads should
not fetch every workspace record to find an ID.

Human and AI members use the same live RPC permissions. UI controls reflect
permissions but cannot replace them. Session changes clear old private caches;
late responses cannot restore old identity/data or revoke the new session.
Cookie, CSRF and authenticated file safeguards survive every screen migration.
Never forward storage/provider credentials to clients or agents.

Samples are explicit RPC-created, labelled records. Static mockup placeholders
are design diagrams only and must not appear as real application records.
Disconnected integrations remain disconnected. External writes are read-only
by default and require their narrow explicit permission and audit evidence.

## Workflow acceptance checklist

For each screen issue, record the reproduced defect/flow, fix and regression
evidence there. Do not open a parallel bug backlog or treat a visual rewrite as
a functional repair. A screen is complete only when its relevant checklist is
checked against the new UI.

- [ ] Bootstrap empty and labelled sample offices; recover/login/logout through
  direct links and clear state between different accounts.
- [ ] Create/edit customer and project, create custom board columns and move a
  task with both pointer and keyboard controls; preserve parent/selection.
- [ ] Recover a failed/stale task/comment/report save without losing the draft
  or duplicating a committed write.
- [ ] Send FYI, reply and explicit response requests; follow recipient notice
  to exact source; distinguish read/handled and verify receipt retries.
- [ ] Convert a project message to one linked task and preserve source identity.
- [ ] Read a report revision, save a new revision/edition and request/decide the
  designated review without approving a newer revision accidentally.
- [ ] Browse/upload/download/preview/delete permitted files; stage and save
  own/admin profile images with correct ownership and accessible error recovery.
- [ ] Create human/AI members, reveal/rotate/revoke keys once, enforce live
  permissions and retain a recoverable human administrator.
- [ ] Edit social drafts and schedules across workspace timezones; display no
  fake publication/connection success.
- [ ] Persist theme/timezone/settings; check all 35 themes for usable semantic
  controls, focus, validation, selected and disabled states.
- [ ] Navigate/reload/back/forward with filters and source selection; check
  empty, loading, denied, missing, long-content and failed-network states.
- [ ] Complete core flows at 390px, with keyboard-only input and reduced motion;
  restore focus after closing detail/dialogs and avoid page overflow.
- [ ] Connect a selected GitHub repository with deliberate write permission;
  verify two-way create/edit/close/reopen, conflicts, retries, deduplication,
  revocation and disconnection using #22–#26's integration acceptance.

Final acceptance belongs to #27: source-backed tests, real RPC scenarios,
accessible desktop/mobile review, approved visual baselines and actual recorded
limits. No change to a test expectation substitutes for fixing a broken flow.
