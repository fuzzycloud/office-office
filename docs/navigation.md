# Navigation and data refresh

The UI uses TanStack Router for browser navigation and TanStack Query for the shared data cache. Previously section selection lived only in React state; it did not create browser URLs and kept the workspace query mounted without a navigation refresh. Form handling uses TanStack Form and is independent of routing.

| Section | URL |
| --- | --- |
| Home | `/` |
| Team | `/team` |
| Notifications and activity | `/notifications` |
| Customers | `/customers` |
| Projects | `/projects` |
| Files | `/files` |
| Research reports | `/reports` |
| Roles and permissions | `/roles` |
| Social queue | `/social` |
| Settings and your profile | `/settings` |

Direct navigation, browser refresh and back/forward should resolve to the same section. An unauthenticated visit keeps the requested section while sign-in is shown, and the section opens after successful login. Unknown routes show a not-found view with a way back to the office. Source links use section URLs with bounded `sourceKind`, `sourceId` and optional exact `revision` search parameters. Task, project discussion and report links restore the relevant detail when the member has access; authorization still happens at the server.

Entering a section revalidates workspace data in the existing QueryClient; section-specific queries such as the report library and key list also refresh when entered. An agent's RPC/MCP change can therefore appear when a human returns to that section, even though the browser did not perform the write. Mutation invalidation remains in place for writes from the current browser. The router does not maintain a second workspace cache, poll agents or bypass server authentication. Failed requests still use the existing sign-in/retry flows.

The Rust static-file service serves the UI entry point with HTTP 200 for section URLs, allowing direct links and reloads behind the standard container server. API and MCP routing remain explicit server routes. Operators using another static host must configure equivalent SPA fallback behavior.

The router uses [TanStack file-based routes](https://tanstack.com/router/latest/docs/routing/file-based-routing) in `apps/web/src/routes`. The Vite router plugin runs before React and generates `routeTree.gen.ts`; do not edit that file. Shared cache revalidation lives in `route-context.ts`. Keep generated route changes with their source route changes so a fresh typecheck works before Vite runs.

## Workspace shell and commands

The authenticated `workspace/WorkspaceShell.tsx` renders a 224px sidebar and a
48px section header. At 720px and below, a real navigation button opens a labelled
native dialog sheet with keyboard containment, Escape dismissal and focus return.
Native section links expose their URLs and active section. Settings stays at the
foot; Roles & permissions remains at `/roles` and is linked from Settings.
`workspace/navigation.ts` supplies the shared typed section descriptors used by
App, the shell and root route recognition.

The command button and `Mod+K` open **Workspace commands**. Search matches the
provided navigation/actions only; it is not a global record search. Arrow keys
and Enter select commands. The shortcut ignores editable controls, IME composition
and an already open modal. App supplies authorized sections and supported create
callbacks; the command menu performs no RPCs and owns no permission policy.
Viewers retain Team read access and omit business/admin create actions. Global
quick creation supports members, customers, projects, notifications and queue posts only where
the existing permission and connection prerequisites are met. Task/report creation
retains its existing contextual flow.

The shell keeps the active module mounted while transient overlays open. Closing
them preserves its filters, selected record and scroll. Activating the current
section link retains its validated source search/hash and suppresses scroll reset.
Choosing the already active section from commands also keeps that source context.
Other section links clear unrelated source selectors; browser Back/reload restores
existing source URLs, including exact report revisions. Screen-specific URL state
is validated by each route; local form drafts remain in the screen that owns them
and are not serialized. No second data cache or draft registry is introduced by
the shell.

Samples remain explicitly marked **Sample workspace**. Persistence/connector
explanations live in relevant settings/status content rather than a global banner
on every screen. Session recovery, private-cache invalidation and write ownership
remain in App; shell and command state unmount when the authenticated workspace
leaves the tree.

## Project workflow context

`projects/search.ts` validates bounded `projectId`, `boardId`, `view`, `q`, `owner`,
`priority`, `status` and `create` selectors alongside existing source selectors.
List is the default task view; a board source link opens Board unless its URL explicitly selects List. Task opening pushes history; filter/view changes
replace the current entry without resetting scroll. Closing a task preserves the
board filters and returns focus to its task control where available. Invalid
explicit project/board/task sources offer recovery without choosing another record.
Project-only search changes avoid workspace revalidation on every keystroke;
entering the section still revalidates data. Global project creation merges into
existing project context so cancellation keeps that context.

## Attention workflow context

`notifications/search.ts` validates optional `scope`, `status`, `notificationId`,
`offset`, `activityOffset` and `compose` selectors alongside existing source links.
The default is My inbox, with a clean `/notifications` URL. Scope, status,
selection and pagination use browser history and survive reload. Office activity
has its own page offset and remains separate from notification status/read state.
Search-only changes do not revalidate the full workspace; route entry still does.

The selected notification opens in a desktop context pane and a modal below
1100px. One mounted content tree preserves its draft when resizing. Mode changes
wait for an already open command, bell or composer dialog to close, preserving
modal order. Closing selection preserves filters and returns focus to its row
when present. Notification links select current state by exact ID; report/file
source links continue to carry their exact historical revision.

## Reports and files

The report library keeps `q`, `status`, `projectId`, `groupBy` (`topic` or
`period`) and `offset` in `/reports`. Opening a report adds its exact
`sourceKind=report` and `sourceId`; an optional `revision` opens a historical
read view. Editor intent is represented by `create` or `edit`, while report body
text and unsaved changes remain local to the editor. Report list pages contain 20
items, and the grouping labels cover the returned page; the RPC response carries
the global order and count.

Files keeps `q`, `category`, `projectId`, `view`, and upload intent in `/files`.
Opening a file uses `sourceKind=file` and its ID; a revision selector is retained
for links, but file metadata and bytes represent the current record. The Files
view and Gallery share category/search state. Their selected detail uses the
desktop context pane or narrow-screen modal, and its close action preserves list
filters. Route-level revalidation refreshes server data when a section is entered.

## Customers and team

Customer search, status and owner filters live in the URL. Team search, user type,
role and status filters do likewise. Opening a record pushes its exact source ID;
filter changes replace the current history entry. Details remain readable when
filters hide their row. Missing links offer recovery, and closing details returns
focus to the row or the search field. Both screens use the shared desktop context
pane and mobile modal. Search-only changes keep the current workspace cache;
entering either section revalidates it.

Create/edit selectors preserve filters on cancellation. After a confirmed save,
incompatible filters are cleared to reveal the returned record, provided the user
is still in the initiating navigation and session. Read-only members can inspect
records; unsupported editor links explain the permission requirement. Team's own
profile action opens the same self-profile fields as Settings. AI key activity
links open the authorized key controls in Settings; secrets remain issuance-only.
