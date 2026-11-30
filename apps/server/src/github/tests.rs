use super::*;
use connectrpc::ErrorCode as Code;

fn sample_connection(project_id: &str, publisher: &str) -> GitHubConnection {
    GitHubConnection {
        project_id: project_id.into(),
        sample: true,
        installation: Some(GitHubInstallation {
            id: 7,
            app_id: 42,
            account_id: 9,
            account_login: "sample-org".into(),
            account_type: "Organization".into(),
            repository_selection: "selected".into(),
            issues_permission: "write".into(),
            ..Default::default()
        })
        .into(),
        repository: Some(GitHubRepository {
            id: 11,
            full_name: "sample-org/project".into(),
            html_url: "https://github.com/sample-org/project".into(),
            visibility: "private".into(),
            has_issues: true,
            ..Default::default()
        })
        .into(),
        status: "connected".into(),
        publisher_ids: if publisher.is_empty() {
            vec![]
        } else {
            vec![publisher.into()]
        },
        revision: 1,
        checked_at: now(),
        updated_by: publisher.into(),
        outbound_fields: outbound_fields(),
        ..Default::default()
    }
}
async fn office() -> (WorkspaceActor, String, String, String) {
    let mut actor = WorkspaceActor::new();
    let session = actor
        .bootstrap(BootstrapAdminRequest {
            name: "Sample GitHub admin".into(),
            email: "sample-github-admin@example.test".into(),
            password: "sample-github-password-123".into(),
            workspace_name: "Sample GitHub office".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    let project = actor
        .save_project(
            session.token.clone(),
            SaveProjectRequest {
                project: Some(Project {
                    name: "Sample GitHub project".into(),
                    status: "active".into(),
                    ..Default::default()
                })
                .into(),
                ..Default::default()
            },
        )
        .unwrap()
        .project
        .unwrap();
    (actor, session.token, session.user.unwrap().id, project.id)
}
#[test]
fn connection_validation_rejects_unsafe_or_inconsistent_metadata() {
    let valid = sample_connection("sample-project", "sample-member");
    assert!(valid_connection(&valid));
    for mode in 0..6 {
        let mut value = valid.clone();
        match mode {
            0 => value.status = "invented-success".into(),
            1 => {
                let mut repo = value.repository.clone().unwrap();
                repo.html_url = "https://evil.example/credential".into();
                value.repository = Some(repo).into();
            }
            2 => {
                let mut repo = value.repository.clone().unwrap();
                repo.full_name = "../etc".into();
                value.repository = Some(repo).into();
            }
            3 => value.status = "disconnected".into(),
            4 => value.revision = 0,
            _ => {
                let mut app = value.installation.clone().unwrap();
                app.suspended = true;
                value.installation = Some(app).into();
            }
        }
        assert!(!valid_connection(&value), "invalid metadata case {mode}");
    }
}
#[tokio::test]
async fn disconnect_clears_explicit_grants_and_rejects_a_stale_command_without_new_events() {
    let (mut actor, token, member, project) = office().await;
    actor
        .state
        .github_connections
        .push(sample_connection(&project, &member));
    let receipt = actor
        .disconnect_github(
            &token,
            DisconnectGitHubRepositoryRequest {
                project_id: project.clone(),
                expected_revision: 1,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(receipt.status, "disconnected");
    assert_eq!(receipt.revision, 2);
    assert!(receipt.publisher_ids.is_empty());
    let events = actor.log.len();
    let error = actor
        .disconnect_github(
            &token,
            DisconnectGitHubRepositoryRequest {
                project_id: project.clone(),
                expected_revision: 1,
                ..Default::default()
            },
        )
        .err()
        .unwrap();
    assert_eq!(error.code, Code::Aborted);
    assert_eq!(actor.log.len(), events);
    assert_eq!(actor.state.github_audit.last().unwrap().actor_id, member);
    assert_eq!(
        actor.state.github_audit.last().unwrap().action,
        "disconnect"
    );
    assert_eq!(
        actor.state.github_audit.last().unwrap().outcome,
        "disconnected"
    );
}
#[tokio::test]
async fn missing_server_configuration_blocks_existing_publish_grants_and_refresh_clears_them() {
    let (mut actor, token, member, project) = office().await;
    actor
        .state
        .github_connections
        .push(sample_connection(&project, &member));
    let denied = actor
        .authorize_github_publish(&token, &project, 1)
        .await
        .err()
        .unwrap();
    assert_eq!(denied.code, Code::FailedPrecondition);
    let connection = actor
        .refresh_github(
            &token,
            RefreshGitHubConnectionRequest {
                project_id: project.clone(),
                expected_revision: 1,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(connection.status, "unavailable");
    assert!(connection.publisher_ids.is_empty());
    assert_eq!(
        actor.state.github_audit.last().unwrap().outcome,
        "not_configured"
    );
}
#[tokio::test]
async fn publishing_rechecks_current_member_role_and_an_explicit_project_grant() {
    let (mut actor, token, member, project) = office().await;
    actor
        .state
        .github_connections
        .push(sample_connection(&project, ""));
    let error = actor
        .authorize_github_publish(&token, &project, 1)
        .await
        .err()
        .unwrap();
    assert_eq!(error.code, Code::PermissionDenied);
    actor.state.github_connections[0].publisher_ids = vec![member.clone()];
    actor
        .state
        .members
        .iter_mut()
        .find(|m| m.id == member)
        .unwrap()
        .role = "viewer".into();
    let error = actor
        .authorize_github_publish(&token, &project, 1)
        .await
        .err()
        .unwrap();
    assert_eq!(error.code, Code::PermissionDenied);
}

fn verification(write: bool) -> Vec<(u16, serde_json::Value)> {
    use super::client::tests::{installation, repository, token};
    let mut token = token();
    token["permissions"]["issues"] = serde_json::json!(if write { "write" } else { "read" });
    vec![(200, installation()), (201, token), (200, repository())]
}
#[tokio::test]
async fn provider_mode_changes_block_grants_and_dispatch_before_any_provider_request() {
    let (mut actor, token, member, project) = office().await;
    let (app, requests) = client::tests::mock(vec![]);
    actor.github_app = Some(Arc::new(app));
    let mut record = sample_connection(&project, &member);
    // A stored live receipt is not authority to use a replacement sample provider.
    record.sample = false;
    actor.state.github_connections.push(record);
    let denied = actor
        .authorize_github_publish(&token, &project, 1)
        .await
        .err()
        .unwrap();
    assert_eq!(denied.code, Code::FailedPrecondition);
    let denied = actor
        .set_github_publishers(
            &token,
            SetGitHubPublishersRequest {
                project_id: project.clone(),
                expected_revision: 1,
                member_ids: vec![member],
                repository_id: 11,
                visibility: "private".into(),
                outbound_fields: outbound_fields(),
                ..Default::default()
            },
        )
        .await
        .err()
        .unwrap();
    assert_eq!(denied.code, Code::FailedPrecondition);
    let receipt = actor
        .refresh_github(
            &token,
            RefreshGitHubConnectionRequest {
                project_id: project,
                expected_revision: 1,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(receipt.status, "needs_verification");
    assert!(!receipt.sample);
    assert!(receipt.publisher_ids.is_empty());
    assert!(requests.lock().unwrap().is_empty());
}

#[tokio::test]
async fn ai_members_need_the_same_explicit_grant_and_live_role_as_humans() {
    let (mut actor, token, _, project) = office().await;
    let saved = actor
        .save_member(
            token.clone(),
            SaveMemberRequest {
                member: Some(Member {
                    name: "Sample GitHub AI".into(),
                    kind: "agent".into(),
                    role: "member".into(),
                    status: "active".into(),
                    ..Default::default()
                })
                .into(),
                ..Default::default()
            },
        )
        .await
        .unwrap();
    let ai = saved.member.id.clone();
    let session = actor.exchange_agent_key(&saved.secret).unwrap();
    let mut responses = verification(true);
    responses.extend(verification(true));
    let (app, requests) = client::tests::mock(responses);
    actor.github_app = Some(Arc::new(app));
    actor
        .state
        .github_connections
        .push(sample_connection(&project, ""));
    assert_eq!(
        actor
            .authorize_github_publish(&session.token, &project, 1)
            .await
            .err()
            .unwrap()
            .code,
        Code::PermissionDenied
    );
    let grant = SetGitHubPublishersRequest {
        project_id: project.clone(),
        expected_revision: 1,
        member_ids: vec![ai.clone()],
        repository_id: 11,
        visibility: "private".into(),
        outbound_fields: outbound_fields(),
        ..Default::default()
    };
    assert_eq!(
        actor
            .set_github_publishers(&session.token, grant.clone())
            .await
            .err()
            .unwrap()
            .code,
        Code::PermissionDenied
    );
    actor.set_github_publishers(&token, grant).await.unwrap();
    assert!(
        actor
            .authorize_github_publish(&session.token, &project, 2)
            .await
            .is_ok()
    );
    assert_eq!(requests.lock().unwrap().len(), 6);
    actor
        .state
        .members
        .iter_mut()
        .find(|member| member.id == ai)
        .unwrap()
        .status = "inactive".into();
    assert!(
        actor
            .authorize_github_publish(&session.token, &project, 2)
            .await
            .is_err()
    );
    assert_eq!(requests.lock().unwrap().len(), 6);
}
#[tokio::test]
async fn a_verified_connection_is_read_only_until_exact_explicit_grant_and_reconnect_resets_it() {
    use super::client::tests::mock;
    let (mut actor, token, member, project) = office().await;
    let mut responses = verification(false);
    responses.extend(verification(true));
    responses.extend(verification(true));
    responses.extend(verification(false));
    let (app, requests) = mock(responses);
    actor.github_app = Some(Arc::new(app));
    let connection = actor
        .connect_github(
            &token,
            ConnectGitHubRepositoryRequest {
                project_id: project.clone(),
                installation_id: 7,
                repository_id: 11,
                expected_revision: 0,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(connection.status, "connected");
    assert_eq!(connection.revision, 1);
    assert!(connection.publisher_ids.is_empty());
    assert_eq!(
        actor
            .authorize_github_publish(&token, &project, 1)
            .await
            .err()
            .unwrap()
            .code,
        Code::PermissionDenied
    );
    assert_eq!(requests.lock().unwrap().len(), 3);
    let mut grant = SetGitHubPublishersRequest {
        project_id: project.clone(),
        expected_revision: 1,
        member_ids: vec![member.clone()],
        repository_id: 999,
        visibility: "private".into(),
        outbound_fields: outbound_fields(),
        ..Default::default()
    };
    assert_eq!(
        actor
            .set_github_publishers(&token, grant.clone())
            .await
            .err()
            .unwrap()
            .code,
        Code::InvalidArgument
    );
    assert_eq!(requests.lock().unwrap().len(), 3);
    grant.repository_id = 11;
    let granted = actor.set_github_publishers(&token, grant).await.unwrap();
    assert_eq!(granted.revision, 2);
    assert_eq!(granted.publisher_ids, vec![member.clone()]);
    assert_eq!(
        actor
            .authorize_github_publish(&token, &project, 1)
            .await
            .err()
            .unwrap()
            .code,
        Code::Aborted
    );
    assert_eq!(requests.lock().unwrap().len(), 6);
    let allowed = actor
        .authorize_github_publish(&token, &project, 2)
        .await
        .unwrap();
    assert_eq!(allowed.repository.id, 11);
    let disconnected = actor
        .disconnect_github(
            &token,
            DisconnectGitHubRepositoryRequest {
                project_id: project.clone(),
                expected_revision: 2,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(disconnected.revision, 3);
    let reconnected = actor
        .connect_github(
            &token,
            ConnectGitHubRepositoryRequest {
                project_id: project.clone(),
                installation_id: 7,
                repository_id: 11,
                expected_revision: 3,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(reconnected.revision, 4);
    assert!(reconnected.publisher_ids.is_empty());
    assert_eq!(actor.state.github_audit.len(), 4);
    assert!(
        actor
            .state
            .github_audit
            .iter()
            .all(|entry| entry.actor_id == member && entry.actor_kind == "human")
    );
    assert!(actor.state.github_audit.iter().all(valid_audit));
    let encoded = serde_json::to_string(&actor.state.github_audit).unwrap();
    assert!(!encoded.contains("secret-installation-token"));
    assert!(!encoded.contains("PRIVATE KEY"));
}
#[tokio::test]
async fn changed_repository_visibility_blocks_publish_and_refresh_requires_a_new_grant() {
    use super::client::tests::{installation, mock, repository};
    let (mut actor, token, member, project) = office().await;
    actor
        .state
        .github_connections
        .push(sample_connection(&project, &member));
    let mut public = repository();
    public["visibility"] = serde_json::json!("public");
    let mut denied = verification(true);
    denied[2].1 = public.clone();
    let mut refreshed = vec![(200, installation())];
    refreshed.extend(verification(true));
    refreshed[3].1 = public;
    denied.extend(refreshed);
    let (app, _) = mock(denied);
    actor.github_app = Some(Arc::new(app));
    assert_eq!(
        actor
            .authorize_github_publish(&token, &project, 1)
            .await
            .err()
            .unwrap()
            .code,
        Code::FailedPrecondition
    );
    let connection = actor
        .refresh_github(
            &token,
            RefreshGitHubConnectionRequest {
                project_id: project,
                expected_revision: 1,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(connection.repository.visibility, "public");
    assert!(connection.publisher_ids.is_empty());
    assert_eq!(connection.revision, 2);
}
#[tokio::test]
async fn suspension_and_revocation_clear_publishers_without_minting_a_token() {
    use super::client::tests::{installation, mock};
    for revoked in [false, true] {
        let (mut actor, token, member, project) = office().await;
        actor
            .state
            .github_connections
            .push(sample_connection(&project, &member));
        let mut suspended = installation();
        suspended["suspended_at"] = serde_json::json!("2026-01-01T00:00:00Z");
        let (app, requests) = mock(if revoked {
            vec![(
                404,
                serde_json::json!({"message":"secret-installation-token"}),
            )]
        } else {
            vec![(200, suspended)]
        });
        actor.github_app = Some(Arc::new(app));
        let connection = actor
            .refresh_github(
                &token,
                RefreshGitHubConnectionRequest {
                    project_id: project,
                    expected_revision: 1,
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert_eq!(
            connection.status,
            if revoked { "revoked" } else { "suspended" }
        );
        assert!(connection.publisher_ids.is_empty());
        assert_eq!(requests.lock().unwrap().len(), 1);
    }
}

fn lifecycle(action: &str) -> Lifecycle {
    Lifecycle {
        id: Uuid::new_v4().to_string(),
        digest: sha256("sample-lifecycle-payload"),
        app_id: 42,
        installation_id: 7,
        event: "installation".into(),
        action: action.into(),
        repository_ids: vec![],
        repository_selection: None,
    }
}
#[test]
fn persisted_delivery_records_require_uuid_digest_and_known_event_kind() {
    let valid = DeliveryRecord {
        id: Uuid::new_v4().to_string(),
        digest: sha256("sample"),
        installation_id: 7,
        event: "installation".into(),
        received_at: now(),
    };
    assert!(valid_delivery(&valid));
    let mut invalid = valid.clone();
    invalid.digest = "not-a-digest".into();
    assert!(!valid_delivery(&invalid));
}
#[tokio::test]
async fn lifecycle_revocation_clears_grants_and_duplicate_delivery_is_event_free() {
    let (mut actor, _token, member, project) = office().await;
    actor
        .state
        .github_connections
        .push(sample_connection(&project, &member));
    let (app, _) = super::client::tests::mock(vec![]);
    actor.github_app = Some(Arc::new(app));
    let delivery = lifecycle("deleted");
    actor.github_lifecycle(delivery.clone()).unwrap();
    assert_eq!(actor.state.github_connections[0].status, "revoked");
    assert!(actor.state.github_connections[0].publisher_ids.is_empty());
    assert_eq!(
        actor.state.github_audit.last().unwrap().actor_kind,
        "provider"
    );
    assert_eq!(actor.state.github_deliveries.len(), 1);
    let events = actor.log.len();
    actor.github_lifecycle(delivery.clone()).unwrap();
    assert_eq!(actor.log.len(), events);
    let mut different = delivery;
    different.digest = sha256("different-payload");
    assert_eq!(
        actor.github_lifecycle(different).err().unwrap().code,
        Code::Aborted
    );
    assert_eq!(actor.log.len(), events);
    actor.github_lifecycle(lifecycle("unsuspend")).unwrap();
    assert_eq!(
        actor.state.github_connections[0].status,
        "needs_verification"
    );
    assert!(actor.state.github_connections[0].publisher_ids.is_empty());
}
#[tokio::test]
async fn lifecycle_before_bootstrap_cannot_create_an_uninitialized_journal() {
    let mut actor = WorkspaceActor::new();
    let (app, _) = super::client::tests::mock(vec![]);
    actor.github_app = Some(Arc::new(app));
    assert_eq!(
        actor
            .github_lifecycle(lifecycle("created"))
            .err()
            .unwrap()
            .code,
        Code::FailedPrecondition
    );
    assert!(actor.log.is_empty());
}

#[tokio::test]
async fn replay_rejects_orphaned_connections_publishers_and_duplicate_delivery_ids() {
    let (mut actor, _token, member, project) = office().await;
    let original = actor.state.clone();
    for mode in 0..3 {
        actor.state = original.clone();
        match mode {
            0 => actor
                .state
                .github_connections
                .push(sample_connection("missing-project", &member)),
            1 => actor
                .state
                .github_connections
                .push(sample_connection(&project, "missing-publisher")),
            _ => {
                let delivery = DeliveryRecord {
                    id: Uuid::new_v4().to_string(),
                    digest: sha256("sample"),
                    installation_id: 7,
                    event: "installation".into(),
                    received_at: now(),
                };
                actor.state.github_deliveries = vec![delivery.clone(), delivery];
            }
        }
        assert!(
            actor.validate_replayed_state().is_err(),
            "invalid GitHub replay case {mode}"
        );
    }
}
#[tokio::test]
async fn lifecycle_transaction_rolls_back_connection_audit_and_delivery_then_replays_once_after_restart()
 {
    use super::client::tests::mock;
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("github.sqlite3");
    let mut responses = verification(false);
    responses.extend(verification(true));
    let (app, _) = mock(responses);
    let service = OfficePreviewService::open(&path)
        .await
        .unwrap()
        .with_github_app(app)
        .await
        .unwrap();
    let session = service
        .bootstrap(BootstrapAdminRequest {
            name: "Sample durable GitHub admin".into(),
            email: "durable-github@example.test".into(),
            password: "sample-durable-github-password-123".into(),
            workspace_name: "Sample durable GitHub office".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    let token = &session.token;
    let EngineOutcome::Project(reply) = service
        .execute(
            token,
            EngineCommand::SaveProject(SaveProjectRequest {
                project: Some(Project {
                    name: "Sample durable GitHub project".into(),
                    status: "active".into(),
                    ..Default::default()
                })
                .into(),
                ..Default::default()
            }),
        )
        .await
        .unwrap()
    else {
        unreachable!()
    };
    let project = reply.project.unwrap().id;
    service
        .execute(
            token,
            EngineCommand::ConnectGitHubRepository(ConnectGitHubRepositoryRequest {
                project_id: project.clone(),
                installation_id: 7,
                repository_id: 11,
                expected_revision: 0,
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    let EngineOutcome::GitHubConnection(granted) = service
        .execute(
            token,
            EngineCommand::SetGitHubPublishers(SetGitHubPublishersRequest {
                project_id: project.clone(),
                expected_revision: 1,
                member_ids: vec![session.user.unwrap().id],
                repository_id: 11,
                visibility: "private".into(),
                outbound_fields: outbound_fields(),
                ..Default::default()
            }),
        )
        .await
        .unwrap()
    else {
        unreachable!()
    };
    let database = rusqlite::Connection::open(&path).unwrap();
    database.execute_batch("CREATE TRIGGER fail_github_audit BEFORE INSERT ON events WHEN NEW.event_type='github_audit' BEGIN SELECT RAISE(ABORT,'sample GitHub audit failure'); END;").unwrap();
    let count: i64 = database
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    let delivery = lifecycle("suspend");
    assert!(
        service
            .ask(|tx| Command::GitHubLifecycle(delivery.clone(), tx))
            .await
            .is_err()
    );
    let unchanged = service
        .ask(|tx| Command::GitHubConnection(token.clone(), project.clone(), tx))
        .await
        .unwrap()
        .connection
        .unwrap();
    assert_eq!(unchanged, granted);
    assert_eq!(
        database
            .query_row("SELECT COUNT(*) FROM events", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        count
    );
    database
        .execute_batch("DROP TRIGGER fail_github_audit;")
        .unwrap();
    service
        .ask(|tx| Command::GitHubLifecycle(delivery.clone(), tx))
        .await
        .unwrap();
    let suspended = service
        .ask(|tx| Command::GitHubConnection(token.clone(), project.clone(), tx))
        .await
        .unwrap()
        .connection
        .unwrap();
    assert_eq!(suspended.status, "suspended");
    assert!(suspended.publisher_ids.is_empty());
    assert_eq!(suspended.revision, 3);
    let committed: i64 = database
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    let payloads = database
        .prepare("SELECT payload FROM events")
        .unwrap()
        .query_map([], |row| row.get::<_, String>(0))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap()
        .join(" ");
    for secret in [
        "secret-installation-token",
        "synthetic-test-secret",
        "PRIVATE KEY",
        token.as_str(),
    ] {
        assert!(
            !payloads.contains(secret),
            "credentials stay outside event payloads"
        );
    }
    service.close().await.unwrap();
    drop(service);
    let (app, _) = mock(vec![]);
    let reopened = OfficePreviewService::open(&path)
        .await
        .unwrap()
        .with_github_app(app)
        .await
        .unwrap();
    reopened
        .ask(|tx| Command::GitHubLifecycle(delivery, tx))
        .await
        .unwrap();
    assert_eq!(
        database
            .query_row("SELECT COUNT(*) FROM events", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        committed
    );
    assert_eq!(
        reopened
            .ask(|tx| Command::GitHubConnection(token.clone(), project.clone(), tx))
            .await
            .unwrap()
            .connection
            .unwrap(),
        suspended
    );
    let audit = reopened
        .ask(|tx| {
            Command::GitHubAudit(
                token.clone(),
                ListGitHubAuditRequest {
                    project_id: project,
                    ..Default::default()
                },
                tx,
            )
        })
        .await
        .unwrap();
    assert_eq!(audit.total_count, 3);
    assert_eq!(audit.entries[0].actor_kind, "provider");
    reopened.close().await.unwrap();
}

#[tokio::test]
async fn signed_repository_selection_changes_with_empty_lists_retire_all_installation_grants() {
    use axum::http::{HeaderMap, HeaderValue};
    use hmac::{Hmac, Mac};
    let (mut actor, token, member, project) = office().await;
    actor
        .state
        .github_connections
        .push(sample_connection(&project, &member));
    let (app, requests) = super::client::tests::mock(vec![]);
    actor.github_app = Some(Arc::new(app));
    for (action, selection, status) in [
        ("removed", "selected", "repository_unavailable"),
        ("added", "all", "needs_verification"),
    ] {
        let body=serde_json::to_vec(&serde_json::json!({"action":action,"repository_selection":selection,"installation":{"id":7,"app_id":42},"repositories_removed":[],"repositories_added":[]})).unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-github-event",
            HeaderValue::from_static("installation_repositories"),
        );
        headers.insert(
            "x-github-delivery",
            HeaderValue::from_str(&Uuid::new_v4().to_string()).unwrap(),
        );
        let mut mac = Hmac::<Sha256>::new_from_slice(b"synthetic-test-secret").unwrap();
        mac.update(&body);
        headers.insert(
            "x-hub-signature-256",
            HeaderValue::from_str(&format!(
                "sha256={}",
                hex::encode(mac.finalize().into_bytes())
            ))
            .unwrap(),
        );
        assert!(webhook::valid_signature(
            b"synthetic-test-secret",
            &headers,
            &body
        ));
        let delivery = webhook::parse_lifecycle(&headers, &body, 42)
            .unwrap()
            .unwrap();
        actor.github_lifecycle(delivery).unwrap();
        assert_eq!(actor.state.github_connections[0].status, status);
        assert!(actor.state.github_connections[0].publisher_ids.is_empty());
    }
    assert_eq!(
        actor
            .authorize_github_publish(&token, &project, 3)
            .await
            .err()
            .unwrap()
            .code,
        Code::PermissionDenied
    );
    assert!(requests.lock().unwrap().is_empty());
}
