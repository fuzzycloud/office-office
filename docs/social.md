# Social planning

The Social queue holds office content plans. Queue and Schedule views share
search, status and channel filters in the URL. Exact post and channel links
preserve those filters, including when the selected post is outside the list.
Channel status and the Demo channel label describe stored records; they do not
establish an authenticated provider connection.

Posts have draft, queued and needs-review statuses. None means published or
approved by a provider. OAuth, live posting and provider receipts remain deferred.
The **Saved by** member is the last saving actor, not an assigned owner or an
immutable creator. Historical post events remain durable, but the browser shows
the current post body and warns when a different revision was requested.

## Scheduling

Queue dates, Schedule groups and editor wall times use the workspace timezone,
independently of the browser timezone. The editor freezes that zone when opened.
Changing workspace settings during editing does not silently reinterpret a draft.
An invalid legacy timezone uses visible UTC fallback without changing Settings.

An untouched schedule retains its exact saved instant, including fractions and
the later occurrence of a repeated daylight-saving hour. Editing a time in a
repeated hour requires choosing the earlier or later UTC offset. Times skipped
by a clock change are rejected. Clearing a schedule is explicit; queued posts
must have a valid schedule. A malformed legacy instant must be replaced or
explicitly cleared before saving.

## Saves and recovery

The browser uses a stable UUID for each new draft and an observed revision for
edits. Pending saves freeze controls and dismissal. Failed saves preserve the
draft. **Retry original save** sends the original attempted payload, even if
the user has since edited the fields. If that retry confirms an earlier save,
newer unsaved fields remain available for the next revision of the same post.
Navigation and Close require an explicit discard choice for unsaved changes.

Humans and AI use the same `SavePost` RPC and live social-write permission.
`SavePostRequest.expected_revision` is optional:

- Present `0`: create revision 1 using the supplied stable UUID.
- Present positive value: replace the observed revision with the next revision.
- Repeating the same ID, observed revision, actor and editable intent returns
  the original committed receipt, including after newer edits or a restart.
- A different actor or intent at that version conflicts without creating events.
- Omitted: legacy blank-ID creation and unconditional known-ID replacement remain
  supported. Unknown nonblank IDs remain rejected. Legacy calls do not acquire
  retry protection merely by omitting the guard.

Authorization is checked before replaying a retained receipt. Revoked credentials
and roles without write permission cannot recover a receipt through a write.
The actor owns revision assignment and last-writer identity. Old unversioned post
events are normalized in the replay copy; stored journal events are not rewritten.
Post events and their activity records use the existing atomic SQLite transaction.

The named client `savePost(post, options?)` opts into the guard when `post.revision`
is supplied, validates the returned ID, version and editable fields, and preserves
call cancellation options. A queue-save receipt is never a publication receipt.
