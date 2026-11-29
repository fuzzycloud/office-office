# Research reports

Reports are shared, durable pages for research findings. Humans and agents use the same actor command and SQLite event journal. They can hold competitor reviews, market research, customer research or other recurring investigations. This slice does not ingest email campaign metrics or produce analytical dashboards.

## Write and read

Open **Reports** and choose **New report**. Add a title, short summary, report content, topic and optional reporting period. Choose Research or Competitor review and draft or published status. A report can link to a project and one of its tasks. Add named HTTP/HTTPS source citations so readers can inspect the evidence.

The reader shows findings, sources, author, last editor and revision. Markdown headings, paragraphs and lists have a safe reading view; embedded HTML is never executed. Source links open outside Office Office and are not fetched or verified by the server. A citation records what the author supplied; it does not prove a claim or a successful external connection.

Search the report library, filter by status or project, group the current results by topic or reporting period, and page through summaries. These selectors are kept in the `/reports` URL, including the search, status, project, grouping and offset. Pages contain 20 reports; the RPC list can return up to 100 per request. Group headings describe the records on the current page, while the server supplies the global ordering and total count. Full report bodies are fetched only when opened.

Opening a report selects its exact ID in the URL and shows its details alongside the library on desktop or in a modal on narrow screens. Report links can carry a revision number; historical revisions are readable, but editing and review requests require the current revision. The editor starts from the observed record and saves with its revision, so stale writes conflict instead of silently replacing newer content. If a save conflicts, the draft remains available; **Reload report and discard draft** explicitly replaces it with the latest record. Navigating away from a dirty editor asks whether to keep editing or discard its changes.

Use **New edition** to create another report under the same topic for a new period; it leaves the previous edition intact. Editing a report instead updates that page and appends another saved-record event. There is no revision-history browser yet.

### Review requests

Review actions are tied to an exact saved report revision. The review context RPC reports whether the current user may request a review and which active reviewers are eligible. Requests are available to report writers for the latest saved revision. Revisions after the first require editor provenance; legacy first revisions remain supported. The requester, report author, current revision editor, inactive members, members without report write permission, and anyone with an existing pending review for that revision are excluded. The client records a stable request ID so retrying an uncertain request returns the original receipts instead of creating duplicate reviews.

Reviewers can approve or request changes on their assigned review; the requester, a Manager or an Admin can cancel it. Decisions use the observed review revision, and the server rejects stale review/report revisions. The report review list and review context can also be read through RPC/MCP. Reviews record workflow state and notes; they do not publish a report automatically.

Draft and published are editorial states, not approval records or separate privacy boundaries. Users with report read access can read both. Viewers cannot write; Members, Managers and Admins have report write permission under the fixed roles.

## Give an agent access

Create an AI user in Team with Member role for writing reports or Viewer for read-only access. Copy its automatically generated key into the MCP client's protected configuration. The user's current role applies to every call; no separate key scopes are needed. See [MCP setup](mcp.md).

The MCP endpoint remains `/mcp`. Report tools are:

| Tool | Use |
| --- | --- |
| `office_list_reports` | Search summaries with `query`, `status`, `project_id`, optional `group_by`, `page_size` and `offset` |
| `office_get_report` | Read a report by `id`, optionally selecting an exact `revision` |
| `office_save_report` | Create a report or save a revision-aware replacement |
| `office_get_report_review_context` | Check review eligibility for a report revision and list eligible reviewers |
| `office_list_report_reviews` | Read review records by report, revision or status |
| `office_request_report_review` | Request review of the current exact revision with a stable request ID |
| `office_decide_report_review` | Record an assigned reviewer's decision or an authorized cancellation |

Example arguments for `office_save_report` (replace the illustrative findings and source with the agent's actual research):

```json
{
  "title": "Competitor review — week 42",
  "kind": "competitor_review",
  "topic": "Competitor reviews",
  "period": "2026-W42",
  "status": "draft",
  "summary": "State the main findings from this investigation.",
  "body": "# Findings\nDescribe the evidence and distinguish observations from inference.\n\n# Next steps\n- Recommend a concrete follow-up.",
  "sources": [
    {"title": "Illustrative source — replace before use", "url": "https://example.test/research"}
  ],
  "expected_revision": 0
}
```

Creation uses a blank or omitted ID and expected revision zero. To edit, first call `office_get_report`, preserve fields you want to keep, and supply its ID and current revision as `expected_revision`. Stale saves return a conflict; read again and reconcile changes. The server owns authorship, timestamps and revision numbers. Raw agent key secrets never appear in report events.

Creation is not idempotent. If a result is uncertain, list and inspect the topic and reporting period before retrying, rather than blindly creating a duplicate. The body limit is 200,000 UTF-8 bytes, with up to 30 source citations. List pages default to 20 and are capped at 100 entries. Use `nextOffset` for the next page; zero means there is no next page. Drafts may have an empty body, while publishing requires findings.

Hermes owns recurring schedules and research execution. For a weekly task, configure Hermes to research, inspect existing editions, and write a new report with the appropriate topic and period. Office Office stores and displays its output; it does not run the research, verify sources or schedule agents.

## Future analytical reports

Email marketing and other analytical reporting need real connector data, metric definitions, time ranges and provenance. Those adapters and dashboards are deferred. No sample campaign numbers or inferred performance are presented as actual business results.
