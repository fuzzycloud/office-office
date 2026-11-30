# Workspace acceptance — 2026-11-30

Issue #43 records the non-GitHub verification split from #27. GitHub synchronization remains pending in #23–#27. This is executable regression evidence for the current preview, not a WCAG certification or production deployment approval.

| Area | Executable evidence | Coverage |
| --- | --- | --- |
| Home, inbox, activity and discussions | [attention-workflows.spec.ts](../../tests/e2e/attention-workflows.spec.ts), [attention-access.spec.ts](../../tests/e2e/attention-access.spec.ts), [work-conversations.spec.ts](../../tests/e2e/work-conversations.spec.ts), [composer.spec.ts](../../tests/e2e/composer.spec.ts) | Recipient/role visibility, exact source links, draft retention and explicit receipts. |
| Projects, boards and tasks | [project-workflows.spec.ts](../../tests/e2e/project-workflows.spec.ts), [boards.spec.ts](../../tests/e2e/boards.spec.ts), [board-drafts.spec.ts](../../tests/e2e/board-drafts.spec.ts), [project-revisions.spec.ts](../../tests/e2e/project-revisions.spec.ts) | URL/history, live conflicts, draft preservation and no unrelated selection. |
| Customers and team | [customer-workflows.spec.ts](../../tests/e2e/customer-workflows.spec.ts), [people-workflows.spec.ts](../../tests/e2e/people-workflows.spec.ts), [people-long-list.spec.ts](../../tests/e2e/people-long-list.spec.ts) | Real saved records, filters, role restrictions, missing-link recovery and focus return. |
| Reports and reviews | [report-workflows.spec.ts](../../tests/e2e/report-workflows.spec.ts), [report-context.spec.ts](../../tests/e2e/report-context.spec.ts), [report-review-workflows.spec.ts](../../tests/e2e/report-review-workflows.spec.ts) | Exact revisions, stable reviewer identity, historical read-only states and failed-read recovery. |
| Files and profile | [file-workflows.spec.ts](../../tests/e2e/file-workflows.spec.ts), [gallery.spec.ts](../../tests/e2e/gallery.spec.ts), [profile-workflows.spec.ts](../../tests/e2e/profile-workflows.spec.ts) | Existing browser-contract fixtures distinguish transport stubs from persisted storage acceptance. |
| Social planning | [social-workflows.spec.ts](../../tests/e2e/social-workflows.spec.ts), [social-scheduling.spec.ts](../../tests/e2e/social-scheduling.spec.ts), [social-recovery.spec.ts](../../tests/e2e/social-recovery.spec.ts), [social-drafts.spec.ts](../../tests/e2e/social-drafts.spec.ts) | Workspace timezone, guarded retries, preserved drafts and no claimed publication. |
| Auth, settings and roles | [auth-workflows.spec.ts](../../tests/e2e/auth-workflows.spec.ts), [settings-workflows.spec.ts](../../tests/e2e/settings-workflows.spec.ts), [settings-drafts.spec.ts](../../tests/e2e/settings-drafts.spec.ts), [cookie-sessions.spec.ts](../../tests/e2e/cookie-sessions.spec.ts), [member-session.spec.ts](../../tests/e2e/member-session.spec.ts), [key-role-boundary.spec.ts](../../tests/e2e/key-role-boundary.spec.ts), [session-boundaries.spec.ts](../../tests/e2e/session-boundaries.spec.ts), [self-key-rotation.spec.ts](../../tests/e2e/self-key-rotation.spec.ts) | Human/AI policy, live roles, account changes, failures, revoked keys and one-time receipts. |
| Shared UI | [ui-foundations.spec.ts](../../tests/e2e/ui-foundations.spec.ts), [shell.spec.ts](../../tests/e2e/shell.spec.ts), [mobile.spec.ts](../../tests/e2e/mobile.spec.ts) | Labels, dialogs, menus, roving tabs, reduced viewport and all theme availability. |
| Visual regression | [tests/visual](../../tests/visual) | Approved desktop/mobile light/dark references; baseline changes require visual review. |

## New verification evidence

Local verification passed `just check` (runtime, Rust tests/strict Clippy, 73 client contracts, frontend types/build) and all 276 isolated browser/RPC cases in 5.9 minutes. The 59 axe scans reported zero confirmed violations and zero incomplete results. Direct browser checks also measure selected/unselected tab text, focus indicators and unfocused input boundaries across all 35 themes. All 20 visual cases passed against 170 approved references with updates disabled. Every one of the 150 changed references was visually reviewed; image dimensions stayed unchanged.

| New suite | Added scenarios | Evidence |
| --- | --- | --- |
| [Theme accessibility](../../tests/e2e/theme-accessibility.spec.ts) | 39 | 35 theme-state scenarios, 22 module-page scans and two held-write cases; 57 axe scans in total. |
| [Workspace accessibility](../../tests/e2e/workspace-accessibility.spec.ts) | 4 | Real keyboard movement/review, nested drafts at exact breakpoints, and enlarged reading text/reflow. |
| [Input accessibility](../../tests/e2e/input-accessibility.spec.ts) | 2 | Both touch-target dimensions and actual reduced-motion computed styles. |
| [Storage/profile accessibility](../../tests/e2e/storage-profile-accessibility.spec.ts) | 1 | Real SDK object bytes, RPC metadata, keyboard selection, restart and soft-delete retention. |
| [Summary hit areas](../../tests/e2e/summary-hit-areas.spec.ts) | 4 | Pointer hit points outside title-button bounds; neighboring Edit/Move controls. |
| [One-time key receipt](../../tests/e2e/key-receipt-accessibility.spec.ts) | 2 | Real AI key rotation, keyboard focus and credential-redacted receipt scans in light/dark. |

## Evidence limits

Automated accessibility scans report confirmed violations separately from incomplete checks. A passing scan does not prove screen-reader usability or every color/state combination. Screen-reader review on assistive hardware, actual browser text zoom and live production storage/provider interoperability must be reported separately if not exercised. Local object storage exercises the real application/SDK over loopback HTTP, without proving interoperability with a live AWS installation.

References for review thresholds: [WCAG non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), [text resizing](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), and [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html). These sources define the review criteria; they do not certify this implementation. Inactive controls are exempt from active contrast thresholds.

## Reproduction commands

Run the focused theme, workspace, input and storage/profile accessibility suites through `pnpm test:e2e`, then the full suite with no retries. Run `just check` and `pnpm test:visual` serially. The visual suite keeps snapshot updates disabled unless individual intentional diffs have been inspected. Axe JSON artifacts retain `violations` and `incomplete` separately. Shared role/session regression evidence is the full browser and Rust run, not new duplicated permission assertions.

## Confirmed defects repaired

| Finding | Evidence before the fix | Repair |
| --- | --- | --- |
| Small touch close button | 32px width in the real customer editor | Shared square/circle actions have a 44px minimum in both dimensions for coarse pointers. |
| Low-contrast small text | Light-theme error 2.87:1, status 1.95:1 and avatar initials 3.03:1; helper text failed in several other themes and enabled unselected tabs measured 4.40:1 in Valentine | Theme-relative text accents, stronger editor helper text, readable status labels and neutral avatar surfaces. |
| Low-contrast focus indicator | Cupcake outline 1.40:1 and Bumblebee 1.57:1 | The focus outline uses the active content color against its surrounding base surface. |
| Unfocused input boundary | Light-theme input boundary 1.53:1 | Shared fields retain a visible theme-relative border before focus. |
| Dark navigation contrast | Active navigation text 2.99:1; small brand mark 4.12:1 | Content-colored active labels and a high-contrast brand mark retain selection backgrounds. |
| Primary action labels | Flat-surface scans exposed small text below 4.5:1 in ten themes | Primary actions use the active theme content/surface pair; decorative noise and text shadows are removed. |
| Key receipt action | Copy key text measured 3.03:1 on its pink secondary surface | Secondary actions use an outlined theme content/surface pair. Real rotation receipts pass light/dark contrast scans. |
| Visible and spoken labels disagreed | Axe label-content-name-mismatch on account and record summary buttons | Native title buttons keep metadata separate; account names include visible initials. Shared stretched hit areas preserve summary clicks. |

Decorative button/alert noise was removed and native select arrows retained so text surfaces can be measured rather than silently treating gradient/image checks as passing. Raw incomplete results remain separate artifacts.

A full scan is more than a theme token comparison: errors, actual keyboard focus, selected indicators and unfocused fields are exercised in the browser. The pointer regressions verify hit points outside native title-button bounds and neighboring edit/move controls.
