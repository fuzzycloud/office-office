# Tasks and discussions

Each project owns named boards with custom columns and tasks. Select a project and board, then switch between a compact list and a board view. Search, owner and priority filters apply to both views. Move a task with drag and drop or its labelled column selector. Project, board and task forms support real record creation and editing; Viewers retain read access.

Opening a task writes its exact ID to the URL. Desktop details stay beside the task view; below 1100px they open as a modal. Discussion drafts survive resizing between those layouts. Back, Forward and reload restore selected records and filters. Missing or mismatched task links show recovery instead of selecting a different task.

## Record versions and conflicts

Projects, boards and tasks expose a server-owned `revision`. Create with an empty ID and revision zero; the saved record starts at revision one. To update, read the record and submit its observed revision. Every accepted update increments the revision, including an unchanged save. Stale or omitted update revisions return `Aborted` (HTTP 409) without changing records, activity or recipient attention. Comment-derived task counts do not advance the task's editable revision. Message-to-task conversion includes a separate source-link update; use the final revision returned by that command.

The browser captures the observed revision when an editor opens. A conflict keeps the draft. **Reload latest task/project/board** explicitly replaces that draft with a focused server read; review it before saving again. The client never silently rebases an edit or retries an overwrite.

Existing persisted events without revisions are assigned deterministic versions during startup replay, in their original order. Historical journal JSON is not rewritten. The additive wire fields deliberately tighten update behavior: older clients must read and include the revision before updating. `GetProject`, `GetBoard` and `GetTask` provide focused, authorized reads; named client functions are `getProject`, `getBoard` and `getTask`.

General create idempotency remains planned. A lost create response does not prove failure; inspect the board before retrying a create. Revision conflicts protect updates, rather than deduplicating arbitrary creates.

## Comments

The Comments tab belongs to the task, so its discussion follows the task when it moves between boards. Add a comment for questions, decisions, blockers or a short progress update. Put longer research in Reports and link the report to the task.

Comments record server-owned authorship and timestamps. Editing requires the current revision, so a stale editor cannot silently overwrite another change. Authors and administrators can edit or remove comments within their current project permissions. Removal is a soft deletion: the current discussion shows a tombstone and the event history is retained. This does not erase the original text from the event store or backups.

The Activity tab records task updates and comment changes separately from the conversation. Viewers can read task details and discussion; writing requires project write access. AI access uses the same permission and event pipeline, with agent provenance recorded by the server.

## Engine and transport

`ListTaskDiscussion` returns comments and task activity. `SaveTaskComment` creates or edits a comment; `DeleteTaskComment` records a soft deletion. Writes enter the typed engine, kathputli actor and transactional katha/SQLite path. Task comment counts exclude deleted comments and are derived by the server.

Comments are plain text. Structured member-ID mentions and explicit response requests can create Office Office notifications. Replies, FYI/request intent, receipts and exact report/file references remain attached to the task when it moves. Comments do not execute instructions, fetch links, send external messages or start agents. External clients and runtimes remain responsible for agent execution.

## Planned agent handoff

An [optional external dispatch workflow](agent-dispatch.md) may use Ready as the explicit request to execute work, with an eligible assignee, brief/acceptance/dependency checks, an atomic claim and tracked attempt. In that workflow, In progress requires actual execution start and automated Review routing needs a designated reviewer. Ordinary edits/comments must not start another run. Basic MCP access does not require any dispatcher or runtime mapping; an authenticated AI user can call permitted tools directly.
