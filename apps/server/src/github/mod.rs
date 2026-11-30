//! GitHub App connections share the ordinary actor and authorization boundary.
use crate::*;
mod client;
pub mod webhook;
#[derive(Clone)]
pub(super) struct Lifecycle {
    pub id: String,
    pub digest: String,
    pub app_id: u64,
    pub installation_id: u64,
    pub event: String,
    pub action: String,
    pub repository_ids: Vec<u64>,
    pub repository_selection: Option<String>,
}
pub use client::GitHubApp;

pub const WEBHOOK_PATH: &str = "/integrations/github/webhook";
pub const DISCLOSURE: &str = "GitHub issues share task titles, descriptions and open/closed state with the selected repository's readers. Public repository issues are visible to everyone. Office project editing does not grant GitHub publishing permission.";
pub(super) fn outbound_fields() -> Vec<String> {
    ["title", "description", "state"]
        .into_iter()
        .map(String::from)
        .collect()
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct DeliveryRecord {
    pub id: String,
    pub digest: String,
    pub installation_id: u64,
    pub event: String,
    pub received_at: i64,
}
pub(super) fn valid_connection(value: &GitHubConnection) -> bool {
    let Some(installation) = value.installation.as_option() else {
        return false;
    };
    let Some(repository) = value.repository.as_option() else {
        return false;
    };
    let parts: Vec<_> = repository.full_name.split('/').collect();
    let safe_part = |part: &str| {
        !part.is_empty()
            && part.len() <= 100
            && part != "."
            && part != ".."
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    };
    let mut publishers = value.publisher_ids.clone();
    publishers.sort();
    publishers.dedup();
    !value.project_id.is_empty()
        && value.revision > 0
        && value.checked_at > 0
        && !value.updated_by.is_empty()
        && installation.id > 0
        && installation.app_id > 0
        && installation.account_id > 0
        && !installation.account_login.is_empty()
        && ["User", "Organization", "Enterprise"].contains(&installation.account_type.as_str())
        && ["all", "selected"].contains(&installation.repository_selection.as_str())
        && ["", "read", "write"].contains(&installation.issues_permission.as_str())
        && repository.id > 0
        && parts.len() == 2
        && parts.iter().all(|p| safe_part(p))
        && repository.html_url == format!("https://github.com/{}", repository.full_name)
        && ["public", "private", "internal"].contains(&repository.visibility.as_str())
        && [
            "connected",
            "disconnected",
            "suspended",
            "revoked",
            "repository_unavailable",
            "permission_changed",
            "unavailable",
            "needs_verification",
        ]
        .contains(&value.status.as_str())
        && value.outbound_fields == outbound_fields()
        && publishers.len() == value.publisher_ids.len()
        && publishers.len() <= 100
        && publishers
            .iter()
            .all(|id| !id.is_empty() && id.len() <= 120)
        && (value.status == "connected" || publishers.is_empty())
        && (value.status != "connected"
            || (!installation.suspended
                && ["read", "write"].contains(&installation.issues_permission.as_str())
                && repository.has_issues
                && !repository.archived
                && !repository.disabled))
        && (publishers.is_empty() || installation.issues_permission == "write")
}
pub(super) fn valid_audit(value: &GitHubAuditEntry) -> bool {
    Uuid::parse_str(&value.id).is_ok()
        && !value.project_id.is_empty()
        && !value.actor_id.is_empty()
        && ["human", "agent", "provider"].contains(&value.actor_kind.as_str())
        && value.occurred_at > 0
        && value.connection_revision > 0
        && value.installation_id > 0
        && value.repository_id > 0
        && [
            "connect",
            "grant_publish",
            "revoke_publish",
            "disconnect",
            "refresh",
            "installation_created",
            "installation_deleted",
            "installation_suspend",
            "installation_unsuspend",
            "repository_access_changed",
            "permissions_changed",
        ]
        .contains(&value.action.as_str())
        && [
            "verified",
            "disconnected",
            "suspended",
            "revoked",
            "repository_unavailable",
            "permission_changed",
            "unavailable",
            "not_configured",
            "needs_verification",
        ]
        .contains(&value.outcome.as_str())
        && (value.provider_status == 0 || (100..=599).contains(&value.provider_status))
        && value.provider_request_id.len() <= 128
        && value
            .provider_request_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b":_-".contains(&b))
}
pub(super) fn valid_delivery(value: &DeliveryRecord) -> bool {
    Uuid::parse_str(&value.id).is_ok()
        && value.digest.len() == 64
        && value.digest.bytes().all(|b| b.is_ascii_hexdigit())
        && value.installation_id > 0
        && ["installation", "installation_repositories"].contains(&value.event.as_str())
        && value.received_at > 0
}
fn missing_config() -> ConnectError {
    ConnectError::failed_precondition("The GitHub App is not configured on this server.")
}
fn provider_error(error: client::ProviderError) -> ConnectError {
    if error.reason == client::ProviderErrorReason::Permission {
        ConnectError::failed_precondition(
            "The GitHub App does not have the required issue permission.",
        )
    } else {
        ConnectError::unavailable(
            "GitHub could not verify access. Refresh the connection before trying again.",
        )
    }
}
impl OfficePreviewService {
    pub async fn authorize_github_issue_write(
        &self,
        token: &str,
        project: &str,
        revision: u32,
    ) -> Result<GitHubConnection, ConnectError> {
        self.ask(|tx| Command::AuthorizeGitHubPublish(token.into(), project.into(), revision, tx))
            .await
    }

    pub async fn with_github_app(mut self, app: GitHubApp) -> Result<Self, ConnectError> {
        let app = Arc::new(app);
        self.ask(|tx| Command::ConfigureGitHub(Some(app.clone()), tx))
            .await?;
        self.github_app = Some(app);
        Ok(self)
    }
    pub async fn with_github_from_env(self) -> anyhow::Result<Self> {
        match GitHubApp::from_env()? {
            Some(app) => Ok(self.with_github_app(app).await?),
            None => Ok(self),
        }
    }
}
impl WorkspaceActor {
    pub(super) fn validate_github_replay(&self) -> anyhow::Result<()> {
        use anyhow::ensure;
        use std::collections::{HashMap, HashSet};
        let mut projects = HashSet::new();
        for connection in &self.state.github_connections {
            ensure!(
                valid_connection(connection) && projects.insert(&connection.project_id),
                "invalid or duplicate GitHub connection"
            );
            ensure!(
                self.state
                    .projects
                    .iter()
                    .any(|project| project.id == connection.project_id),
                "GitHub connection project missing"
            );
            ensure!(
                connection.publisher_ids.iter().all(|id| self
                    .state
                    .members
                    .iter()
                    .any(|member| member.id == *id)),
                "GitHub publisher missing"
            );
            ensure!(
                self.state
                    .members
                    .iter()
                    .any(|member| member.id == connection.updated_by)
                    || connection.updated_by
                        == format!("github:installation:{}", connection.installation.id),
                "GitHub connection author missing"
            );
        }
        let mut ids = HashSet::new();
        let mut versions: HashMap<&str, HashSet<u32>> = HashMap::new();
        for audit in &self.state.github_audit {
            ensure!(
                valid_audit(audit) && ids.insert(&audit.id),
                "invalid or duplicate GitHub audit record"
            );
            let connection = self
                .state
                .github_connections
                .iter()
                .find(|v| v.project_id == audit.project_id)
                .ok_or_else(|| anyhow::anyhow!("GitHub audit connection missing"))?;
            ensure!(
                audit.connection_revision <= connection.revision
                    && versions
                        .entry(&audit.project_id)
                        .or_default()
                        .insert(audit.connection_revision),
                "invalid GitHub audit version"
            );
            if audit.actor_kind == "provider" {
                ensure!(
                    audit.actor_id == format!("github:installation:{}", audit.installation_id),
                    "invalid GitHub provider identity"
                );
            } else {
                ensure!(
                    self.state
                        .members
                        .iter()
                        .any(|member| member.id == audit.actor_id
                            && (if member.kind == "agent" {
                                "agent"
                            } else {
                                "human"
                            }) == audit.actor_kind),
                    "GitHub audit actor missing"
                );
            }
        }
        for connection in &self.state.github_connections {
            ensure!(
                versions
                    .get(connection.project_id.as_str())
                    .map_or(0, HashSet::len)
                    == connection.revision as usize,
                "GitHub audit history incomplete"
            );
        }
        ids.clear();
        for delivery in &self.state.github_deliveries {
            ensure!(
                valid_delivery(delivery) && ids.insert(&delivery.id),
                "invalid or duplicate GitHub delivery"
            );
        }
        Ok(())
    }

    pub(super) fn github_lifecycle(&mut self, delivery: Lifecycle) -> Result<(), ConnectError> {
        if !self.setup {
            return Err(ConnectError::failed_precondition(
                "Set up the office before receiving GitHub deliveries.",
            ));
        }
        let app = self.github_app.as_ref().ok_or_else(missing_config)?;
        if delivery.app_id != app.app_id() {
            return Err(denied());
        }
        if let Some(saved) = self
            .state
            .github_deliveries
            .iter()
            .find(|saved| saved.id == delivery.id)
        {
            return if saved.digest == delivery.digest {
                Ok(())
            } else {
                Err(ConnectError::aborted(
                    "The delivery ID was already used for another payload.",
                ))
            };
        }
        let (status, action) = match (delivery.event.as_str(), delivery.action.as_str()) {
            ("installation", "deleted") => ("revoked", "installation_deleted"),
            ("installation", "suspend") => ("suspended", "installation_suspend"),
            ("installation", "unsuspend") => ("needs_verification", "installation_unsuspend"),
            ("installation", "created") => ("needs_verification", "installation_created"),
            ("installation", "new_permissions_accepted") => {
                ("needs_verification", "permissions_changed")
            }
            ("installation_repositories", "removed") => {
                ("repository_unavailable", "repository_access_changed")
            }
            ("installation_repositories", "added") => {
                ("needs_verification", "repository_access_changed")
            }
            _ => return Err(bad("Unsupported GitHub lifecycle action.")),
        };
        let repository_ids: std::collections::HashSet<_> =
            delivery.repository_ids.into_iter().collect();
        let mut changes = Vec::new();
        for current in self.state.github_connections.iter().filter(|connection| {
            connection.installation.id == delivery.installation_id
                && connection.status != "disconnected"
                && (delivery.event == "installation"
                    || repository_ids.is_empty()
                    || delivery
                        .repository_selection
                        .as_ref()
                        .is_some_and(|selection| {
                            selection != &connection.installation.repository_selection
                        })
                    || repository_ids.contains(&connection.repository.id))
        }) {
            let mut record = current.clone();
            record.revision = record.revision.checked_add(1).ok_or_else(|| {
                ConnectError::aborted("GitHub connection revision limit reached.")
            })?;
            record.status = status.into();
            record.publisher_ids.clear();
            record.checked_at = now();
            record.updated_by = format!("github:installation:{}", delivery.installation_id);
            if let Some(selection) = &delivery.repository_selection {
                let mut installed = record.installation.clone().unwrap();
                installed.repository_selection = selection.clone();
                record.installation = Some(installed).into();
            }
            if delivery.action == "suspend" || delivery.action == "unsuspend" {
                let mut installation = record.installation.clone().unwrap();
                installation.suspended = delivery.action == "suspend";
                record.installation = Some(installation).into();
            }
            let audit = GitHubAuditEntry {
                id: id(),
                project_id: record.project_id.clone(),
                actor_id: record.updated_by.clone(),
                actor_kind: "provider".into(),
                action: action.into(),
                outcome: status.into(),
                installation_id: record.installation.id,
                repository_id: record.repository.id,
                connection_revision: record.revision,
                occurred_at: now(),
                ..Default::default()
            };
            if !valid_connection(&record) || !valid_audit(&audit) {
                return Err(ConnectError::internal("Invalid GitHub lifecycle metadata."));
            }
            changes.push((record, audit));
        }
        let received = DeliveryRecord {
            id: delivery.id,
            digest: delivery.digest,
            installation_id: delivery.installation_id,
            event: delivery.event,
            received_at: now(),
        };
        if !valid_delivery(&received) {
            return Err(bad("Invalid GitHub delivery identity."));
        }
        for (record, audit) in changes {
            self.commit(
                Edit::GitHubConnection(record),
                "GitHub",
                "GitHub repository access changed",
            );
            self.github_event(Event::GitHubAudit(audit), "github_audit_recorded");
        }
        self.github_event(Event::GitHubDelivery(received), "github_delivery_recorded");
        Ok(())
    }

    pub(super) fn github_status(
        &self,
        token: &str,
    ) -> Result<GetGitHubStatusResponse, ConnectError> {
        self.user(token)?;
        Ok(GetGitHubStatusResponse {
            configured: self.github_app.is_some(),
            install_url: self
                .github_app
                .as_ref()
                .map(|app| app.installation_url())
                .unwrap_or_default(),
            webhook_path: WEBHOOK_PATH.into(),
            outbound_fields: outbound_fields(),
            disclosure: DISCLOSURE.into(),
            sample_provider: self
                .github_app
                .as_ref()
                .is_some_and(|app| app.is_sample_provider()),
            ..Default::default()
        })
    }
    pub(super) async fn github_installations(
        &self,
        token: &str,
        page: u32,
    ) -> Result<ListGitHubInstallationsResponse, ConnectError> {
        self.admin(token)?;
        let app = self.github_app.as_ref().ok_or_else(missing_config)?;
        let (values, next) = app
            .list_installations(page.max(1))
            .await
            .map_err(provider_error)?;
        Ok(ListGitHubInstallationsResponse {
            installations: values.into_iter().map(installation).collect(),
            next_page: next.unwrap_or(0),
            ..Default::default()
        })
    }
    pub(super) async fn github_repositories(
        &self,
        token: &str,
        request: ListGitHubRepositoriesRequest,
    ) -> Result<ListGitHubRepositoriesResponse, ConnectError> {
        self.admin(token)?;
        let app = self.github_app.as_ref().ok_or_else(missing_config)?;
        let (values, next) = app
            .list_repositories(request.installation_id, request.page.max(1))
            .await
            .map_err(provider_error)?;
        Ok(ListGitHubRepositoriesResponse {
            repositories: values.into_iter().map(repository).collect(),
            next_page: next.unwrap_or(0),
            ..Default::default()
        })
    }
    fn github_project(&self, actor: &Principal, project: &str) -> Result<(), ConnectError> {
        Self::permit(actor, "projects", false)?;
        if !self.state.projects.iter().any(|p| p.id == project) {
            return Err(ConnectError::not_found("Project unavailable."));
        }
        Ok(())
    }
    pub(super) fn github_connection(
        &self,
        token: &str,
        project: &str,
    ) -> Result<GetGitHubConnectionResponse, ConnectError> {
        let actor = self.user(token)?;
        self.github_project(&actor, project)?;
        Ok(GetGitHubConnectionResponse {
            connection: self
                .state
                .github_connections
                .iter()
                .find(|v| v.project_id == project)
                .cloned()
                .into(),
            ..Default::default()
        })
    }
    pub(super) fn github_audit(
        &self,
        token: &str,
        request: ListGitHubAuditRequest,
    ) -> Result<ListGitHubAuditResponse, ConnectError> {
        let actor = self.user(token)?;
        self.github_project(&actor, &request.project_id)?;
        if request.page_size > 100 {
            return Err(bad("Page size must be at most 100."));
        }
        let entries: Vec<_> = self
            .state
            .github_audit
            .iter()
            .rev()
            .filter(|v| v.project_id == request.project_id)
            .collect();
        let total = entries.len();
        let size = if request.page_size == 0 {
            50
        } else {
            request.page_size as usize
        };
        let offset = request.offset as usize;
        Ok(ListGitHubAuditResponse {
            entries: entries
                .into_iter()
                .skip(offset)
                .take(size)
                .cloned()
                .collect(),
            total_count: total as u32,
            next_offset: if offset.saturating_add(size) < total {
                (offset + size) as u32
            } else {
                0
            },
            ..Default::default()
        })
    }
    pub(super) async fn connect_github(
        &mut self,
        token: &str,
        request: ConnectGitHubRepositoryRequest,
    ) -> Result<GitHubConnection, ConnectError> {
        let actor = self.admin(token)?;
        self.github_project(&actor, &request.project_id)?;
        self.github_expected(&request.project_id, request.expected_revision, true)?;
        if request.installation_id == 0 || request.repository_id == 0 {
            return Err(bad("Select an authorized installation and repository."));
        }
        let app = self.github_app.as_ref().ok_or_else(missing_config)?;
        let (installed, repo) = app
            .resolve_repository(request.installation_id, request.repository_id, false)
            .await
            .map_err(provider_error)?;
        let record = GitHubConnection {
            project_id: request.project_id,
            sample: app.is_sample_provider(),
            installation: Some(installation(installed)).into(),
            repository: Some(repository(repo)).into(),
            status: "connected".into(),
            publisher_ids: vec![],
            ..Default::default()
        };
        self.save_github(record, &actor, "connect", "verified", 200)
    }
    pub(super) async fn set_github_publishers(
        &mut self,
        token: &str,
        request: SetGitHubPublishersRequest,
    ) -> Result<GitHubConnection, ConnectError> {
        let actor = self.admin(token)?;
        self.github_project(&actor, &request.project_id)?;
        let mut record = self
            .github_expected(&request.project_id, request.expected_revision, false)?
            .unwrap();
        if request.member_ids.len() > 100 {
            return Err(bad("At most 100 members may publish for a connection."));
        }
        let mut members = request.member_ids.clone();
        members.sort();
        members.dedup();
        if members.len() != request.member_ids.len() {
            return Err(bad("Publisher IDs must be unique."));
        }
        if members.is_empty() {
            if record.publisher_ids.is_empty() {
                return Ok(record);
            }
            record.publisher_ids.clear();
            return self.save_github(record, &actor, "revoke_publish", "verified", 0);
        }
        if record.status != "connected" {
            return Err(ConnectError::failed_precondition(
                "Verify the connection before granting publishing access.",
            ));
        }
        for id in &members {
            if !self.state.members.iter().any(|member| {
                member.id == *id
                    && member.status == "active"
                    && role_permissions(&member.role).contains(&"projects:write".to_string())
            }) {
                return Err(bad(
                    "Every publisher must be an active member with project write permission.",
                ));
            }
        }
        let mut fields = request.outbound_fields.clone();
        fields.sort();
        let mut expected = outbound_fields();
        expected.sort();
        if request.repository_id != record.repository.id
            || request.visibility != record.repository.visibility
            || fields != expected
        {
            return Err(bad(
                "Acknowledge the selected repository, its visibility and the exact exported fields.",
            ));
        }
        let app = self.github_app.as_ref().ok_or_else(missing_config)?;
        if record.sample != app.is_sample_provider() {
            return Err(ConnectError::failed_precondition(
                "Provider mode changed. Reconnect explicitly before granting publishing access.",
            ));
        }
        let (installed, repo) = app
            .resolve_repository(record.installation.id, record.repository.id, true)
            .await
            .map_err(provider_error)?;
        let installed = installation(installed);
        let repo = repository(repo);
        if !same_boundary(&record, &installed, &repo) {
            return Err(ConnectError::failed_precondition(
                "Repository access or visibility changed. Refresh and review it before granting publishing access.",
            ));
        }
        record.publisher_ids = members;
        self.save_github(record, &actor, "grant_publish", "verified", 200)
    }
    pub(super) fn disconnect_github(
        &mut self,
        token: &str,
        request: DisconnectGitHubRepositoryRequest,
    ) -> Result<GitHubConnection, ConnectError> {
        let actor = self.admin(token)?;
        self.github_project(&actor, &request.project_id)?;
        let mut record = self
            .github_expected(&request.project_id, request.expected_revision, false)?
            .unwrap();
        if record.status == "disconnected" {
            return Ok(record);
        }
        record.status = "disconnected".into();
        record.publisher_ids.clear();
        self.save_github(record, &actor, "disconnect", "disconnected", 0)
    }
    pub(super) async fn refresh_github(
        &mut self,
        token: &str,
        request: RefreshGitHubConnectionRequest,
    ) -> Result<GitHubConnection, ConnectError> {
        let actor = self.admin(token)?;
        self.github_project(&actor, &request.project_id)?;
        let mut record = self
            .github_expected(&request.project_id, request.expected_revision, false)?
            .unwrap();
        if record.status == "disconnected" {
            return Err(ConnectError::failed_precondition(
                "Reconnect explicitly before refreshing this repository.",
            ));
        }
        let Some(app) = self.github_app.clone() else {
            record.status = "unavailable".into();
            record.publisher_ids.clear();
            return self.save_github(record, &actor, "refresh", "not_configured", 0);
        };
        if record.sample != app.is_sample_provider() {
            record.status = "needs_verification".into();
            record.publisher_ids.clear();
            return self.save_github(record, &actor, "refresh", "not_configured", 0);
        }
        let installed = match app.installation(record.installation.id).await {
            Ok(value) => value,
            Err(error) => {
                record.status = if error.status == Some(404) {
                    "revoked"
                } else {
                    "unavailable"
                }
                .into();
                record.publisher_ids.clear();
                let outcome = record.status.clone();
                return self.save_github(
                    record,
                    &actor,
                    "refresh",
                    &outcome,
                    error.status.unwrap_or(0) as u32,
                );
            }
        };
        if installed.suspended {
            record.installation = Some(installation(installed)).into();
            record.status = "suspended".into();
            record.publisher_ids.clear();
            return self.save_github(record, &actor, "refresh", "suspended", 200);
        }
        match app
            .resolve_repository(
                record.installation.id,
                record.repository.id,
                !record.publisher_ids.is_empty(),
            )
            .await
        {
            Ok((installed, repo)) => {
                let installed = installation(installed);
                let repo = repository(repo);
                if !same_boundary(&record, &installed, &repo) {
                    record.publisher_ids.clear()
                }
                record.installation = Some(installed).into();
                record.repository = Some(repo).into();
                record.status = "connected".into();
                self.save_github(record, &actor, "refresh", "verified", 200)
            }
            Err(error) => {
                record.status = if error.status == Some(404) {
                    "repository_unavailable"
                } else if error.reason == client::ProviderErrorReason::Permission {
                    "permission_changed"
                } else {
                    "unavailable"
                }
                .into();
                record.publisher_ids.clear();
                let outcome = record.status.clone();
                self.save_github(
                    record,
                    &actor,
                    "refresh",
                    &outcome,
                    error.status.unwrap_or(0) as u32,
                )
            }
        }
    }
    pub(super) async fn authorize_github_publish(
        &self,
        token: &str,
        project: &str,
        revision: u32,
    ) -> Result<GitHubConnection, ConnectError> {
        let actor = self.user(token)?;
        Self::permit(&actor, "projects", true)?;
        self.github_project(&actor, project)?;
        let record = self.github_expected(project, revision, false)?.unwrap();
        if !record.publisher_ids.contains(&actor.id) {
            return Err(denied());
        }
        if record.status != "connected" {
            return Err(ConnectError::failed_precondition(
                "The GitHub connection is not ready for publishing.",
            ));
        }
        let app = self.github_app.as_ref().ok_or_else(missing_config)?;
        if record.sample != app.is_sample_provider() {
            return Err(ConnectError::failed_precondition(
                "Provider mode changed. Reconnect explicitly before granting publishing access.",
            ));
        }
        let (installed, repo) = app
            .resolve_repository(record.installation.id, record.repository.id, true)
            .await
            .map_err(provider_error)?;
        if !same_boundary(&record, &installation(installed), &repository(repo)) {
            return Err(ConnectError::failed_precondition(
                "Repository access or visibility changed; an administrator must review publishing access again.",
            ));
        }
        Ok(record)
    }
    fn github_expected(
        &self,
        project: &str,
        revision: u32,
        allow_new: bool,
    ) -> Result<Option<GitHubConnection>, ConnectError> {
        let saved = self
            .state
            .github_connections
            .iter()
            .find(|v| v.project_id == project)
            .cloned();
        match saved {
            Some(value) if revision > 0 && value.revision == revision => Ok(Some(value)),
            None if revision == 0 && allow_new => Ok(None),
            None => Err(ConnectError::failed_precondition(
                "Connect a verified GitHub repository first.",
            )),
            _ => Err(ConnectError::aborted(
                "The GitHub connection changed. Reload it before trying again.",
            )),
        }
    }
    fn save_github(
        &mut self,
        mut record: GitHubConnection,
        actor: &Principal,
        action: &str,
        outcome: &str,
        provider_status: u32,
    ) -> Result<GitHubConnection, ConnectError> {
        let current = self
            .state
            .github_connections
            .iter()
            .find(|v| v.project_id == record.project_id)
            .map_or(0, |v| v.revision);
        record.revision = current
            .checked_add(1)
            .ok_or_else(|| ConnectError::aborted("GitHub connection revision limit reached."))?;
        record.checked_at = now();
        record.updated_by = actor.id.clone();
        record.outbound_fields = outbound_fields();
        if !valid_connection(&record) {
            return Err(ConnectError::internal(
                "GitHub returned inconsistent connection metadata.",
            ));
        }
        let audit = GitHubAuditEntry {
            id: id(),
            project_id: record.project_id.clone(),
            actor_id: actor.id.clone(),
            actor_kind: Self::actor_kind(actor).into(),
            action: action.into(),
            outcome: outcome.into(),
            installation_id: record.installation.id,
            repository_id: record.repository.id,
            connection_revision: record.revision,
            occurred_at: now(),
            provider_status,
            ..Default::default()
        };
        if !valid_audit(&audit) {
            return Err(ConnectError::internal("Invalid GitHub audit metadata."));
        }
        self.commit_actor(
            Edit::GitHubConnection(record.clone()),
            actor,
            "GitHub connection access changed",
        );
        self.github_event(Event::GitHubAudit(audit), "github_audit_recorded");
        Ok(record)
    }
    fn github_event(&mut self, event: Event, name: &str) {
        self.log.push(EventWrite {
            id: Uuid::new_v4(),
            correlation_id: None,
            causation_id: None,
            name: name.into(),
            data: event.clone(),
            metadata: None,
        });
        self.state = Projection.apply(std::mem::take(&mut self.state), &event);
    }
}
fn same_boundary(
    current: &GitHubConnection,
    installed: &GitHubInstallation,
    repo: &GitHubRepository,
) -> bool {
    current.installation.id == installed.id
        && current.installation.app_id == installed.app_id
        && current.installation.account_id == installed.account_id
        && current.installation.repository_selection == installed.repository_selection
        && current.installation.issues_permission == installed.issues_permission
        && !installed.suspended
        && current.repository.id == repo.id
        && current.repository.full_name == repo.full_name
        && current.repository.visibility == repo.visibility
        && repo.has_issues
        && !repo.archived
        && !repo.disabled
}
fn installation(v: client::Installation) -> GitHubInstallation {
    GitHubInstallation {
        id: v.id,
        app_id: v.app_id,
        account_id: v.account_id,
        account_login: v.account_login,
        account_type: v.account_type,
        repository_selection: v.repository_selection,
        issues_permission: v.issues_permission,
        suspended: v.suspended,
        ..Default::default()
    }
}
fn repository(v: client::Repository) -> GitHubRepository {
    GitHubRepository {
        id: v.id,
        full_name: v.full_name,
        visibility: v.visibility,
        html_url: v.html_url,
        has_issues: v.has_issues,
        archived: v.archived,
        disabled: v.disabled,
        ..Default::default()
    }
}
#[cfg(test)]
mod tests;
