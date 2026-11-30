---
governs:
  paths: [apps/server/src/github/**, tests/e2e/github*]
  shapes: [operator-setup, permission-boundary, recovery]
  verify: source
---

# GitHub App connection

Office Office can verify a GitHub App installation and associate one repository
with a project. This connection setup records the repository boundary and named
publishers. Issue creation and ongoing issue synchronization are not implemented
in this slice; those are later work (issues 23–26). Connecting an App does not
publish a task or create a GitHub issue. The configured indicator only means
the server loaded valid App settings; it does not claim that an installation or
repository is connected.

## Configure the GitHub App

Create a GitHub App under the organization or user that will own it. Configure
only these repository permissions:

- **Metadata: Read-only**. GitHub requires this for repository discovery.
- **Issues: Read and write**. Read access verifies the selected repository;
  write access is required before an administrator can grant a member the
  future issue-publishing capability. The current build does not write issues.

Do not request Contents, Actions, Administration, Pull requests, or unrelated
permissions. GitHub automatically delivers **Installation** and
**Installation repositories** lifecycle events to GitHub Apps; no manual
subscription is required. Issue events are not used here.
When installing the App, choose **Only select repositories** and select only
the repositories this office needs to verify.

Set the App's webhook URL to the public HTTPS address of
`/integrations/github/webhook`. Configure a strong webhook secret in GitHub.
The handler verifies `X-Hub-Signature-256` against the exact raw request bytes
before parsing a supported delivery. It accepts lifecycle events only; other
events receive an accepted response without changing Office Office state.
Keep the application behind a protected ingress and expose this route only as
needed for GitHub delivery. Do not disable signature verification at a proxy.

Provide these settings to the server process:

| Environment variable | Value |
| --- | --- |
| `OFFICE_GITHUB_APP_ID` | Numeric App ID from the GitHub App settings. |
| `OFFICE_GITHUB_CLIENT_ID` | GitHub App client ID. Optional for compatibility; defaults to the App ID. |
| `OFFICE_GITHUB_APP_SLUG` | App slug used to construct the installation URL. |
| `OFFICE_GITHUB_PRIVATE_KEY_FILE` | Absolute path to the downloaded App private-key PEM. |
| `OFFICE_GITHUB_WEBHOOK_SECRET_FILE` | Absolute path to a file containing the webhook secret configured in GitHub. |

Keep the PEM and webhook-secret files outside the repository, image, and SQLite
volume. On Unix, make each a regular file readable only by its owner, normally
mode `0600`, and ensure the server's service account owns or can read it. The
server rejects files with group/other permissions and symbolic links. Protect
and back up these files separately from the database; the event journal does
not contain them. If any App setting is provided, configure all required
settings and both files before restarting. With no App settings, the server
reports the App as unconfigured. Partial configuration prevents startup.
The current private-file permission check is supported on Unix; configuration
is rejected on other operating systems.

The private key signs short-lived App JWTs in memory. Installation access tokens
are short-lived and used only for the provider request that needs them. The
server does not return either credential through RPC, write them to SQLite
journal events, or include them in provider error text. Keep process environment
and file paths private as well, and never put credential values in logs or
support reports.

## Connect a repository and grant access

An Office Office Admin can discover installations and repositories, connect a
repository to an existing project, inspect the saved connection, refresh its
provider state, or disconnect it. Discovery and connection management require
Admin authority. Other roles can read a connection only when they have project
read access; project IDs do not create project-level isolation.

A connection is scoped to one project and one GitHub repository. Before
confirming, review the organization/account, repository name, repository
visibility, and outbound-field disclosure. The current contract names exactly
three fields: **title**, **description**, and **state**. A public repository
makes any future issue content visible to everyone. The disclosure is an
acknowledgment of the selected boundary; it is not a claim that synchronization
is active.

Only an Admin can explicitly grant publishing access. The grant lists active
members who also have `projects:write`; project write access alone does not
make someone a publisher. Before saving the grant, Office Office rechecks the
installation's current issue-write permission, repository availability,
visibility, and the acknowledged field set. Each change uses an expected
connection revision, so a stale screen must reload before changing the
connection or publisher list. Removing all publishers revokes the grant.

A member's publishing authorization is separate from general project ACLs and
requires all of the following: an active account with `projects:write`, an
explicit publisher grant on that connection, a matching connection revision,
a connected status, and a fresh provider verification. This internal server function is an
authorization seam for later issue-sync work; it does not currently create,
edit, close, or otherwise synchronize GitHub issues. The future dispatcher must
run this check in its serialized actor operation immediately before each
provider write; a previously returned authorization receipt is not permission
to dispatch later.

## Lifecycle changes and recovery

The signed webhook handles installation creation/deletion, suspension and
unsuspension, permission acceptance changes, and repository additions or
removals. Delivery IDs are deduplicated; retrying the same signed delivery does
not append the lifecycle change again. A delivery ID reused with another body
is rejected.

Lifecycle changes are recorded through the actor and SQLite event transaction.
The connection revision advances, a secret-free audit entry records the actor,
action, outcome and provider status, and publisher grants are cleared whenever
GitHub access needs review. In particular:

- **Suspended installation:** the connection becomes suspended and grants are
  cleared. Resolve the suspension in GitHub, then have an Admin refresh and
  review the connection before granting publishers again.
- **Unsuspended or newly installed App:** the connection needs verification.
  An Admin refreshes it, checks the repository boundary and reapplies any
  needed publisher grants.
- **Installation revoked/deleted:** the connection becomes revoked and grants
  are cleared. Reinstall the App with selected-repository access, then connect
  the new installation to the project using the current connection revision.
- **Repository removed or unavailable:** the connection is marked unavailable
  and grants are cleared. Restore the repository's access in GitHub, then
  refresh. If the installation no longer includes the repository, reconnect
  only after selecting it again.
- **Issue permission reduced or visibility/access changed:** refresh reports
  the changed provider state and clears grants when the reviewed boundary no
  longer matches. An Admin must review and explicitly grant again.

If a webhook delivery is missed or the App was unavailable during restart, use
**Refresh connection** as an Admin. Refresh queries GitHub again and records a
new revision and audit outcome. A revoked installation requires a new install;
a disconnected connection must be explicitly reconnected. Do not restore an old
database snapshot and assume its publisher grants are still valid. Recheck the
live GitHub installation and repository after any database restore or credential
rotation.

The connection, audit, and delivery records are durable event data. A failed
SQLite transaction rolls the staged in-memory changes back, and restart replays
committed events. The App credentials are loaded again from the configured
files at startup; if they are missing or invalid, provider operations cannot
verify access. Restore the files and environment first, then refresh each
connection. Credential rotation does not make an old connection healthy by
itself.

## Local provider fixture

End-to-end tests can use a fake loopback GitHub API instead of the live service.
The server's `github-test-api` Cargo feature is disabled by default. Only a
build with that feature may set `OFFICE_GITHUB_TEST_API_URL`, and the server
accepts only a plain HTTP URL bound to `127.0.0.1` with an explicit port and no
path, query, fragment, username, or password. Do not set this variable in a
hosted or production environment.

The test fixture creates a labeled sample account and repository, generates
its own RSA key, and writes the private key and webhook secret to mode-`0600`
temporary files. Its API records request method/path and safe permission and
repository-ID inputs without recording authorization headers. It can sign
sample lifecycle webhook bodies and simulate provider failures. It never
connects to GitHub or implements issue writes. Sample connections are marked as
sample-provider data; they cannot be converted into live publishing grants.
