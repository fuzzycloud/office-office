use connectrpc::ErrorCode;
use office_server::{EngineCommand, EngineOutcome, OfficePreviewService, proto::office::v1::*};

async fn bootstrap(service: &OfficePreviewService, samples: bool) -> String {
    service
        .bootstrap(BootstrapAdminRequest {
            name: "Admin".into(),
            email: "admin@example.test".into(),
            password: "notification-password-123".into(),
            workspace_name: "Office".into(),
            load_demo_data: samples,
            ..Default::default()
        })
        .await
        .unwrap()
        .token
}
async fn save_member(
    service: &OfficePreviewService,
    admin: &str,
    member: Member,
) -> SaveMemberResponse {
    let EngineOutcome::Member(saved) = service
        .execute(
            admin,
            EngineCommand::SaveMember(SaveMemberRequest {
                member: Some(member).into(),
                ..Default::default()
            }),
        )
        .await
        .unwrap()
    else {
        panic!("wrong outcome")
    };
    saved
}
async fn agent(
    service: &OfficePreviewService,
    admin: &str,
    name: &str,
    role: &str,
) -> (Member, String) {
    let saved = save_member(
        service,
        admin,
        Member {
            name: name.into(),
            kind: "agent".into(),
            role: role.into(),
            status: "active".into(),
            ..Default::default()
        },
    )
    .await;
    let token = service
        .exchange_agent_key(&saved.secret)
        .await
        .unwrap()
        .token;
    (saved.member.unwrap(), token)
}
async fn notice(service: &OfficePreviewService, sender: &str, recipient: &str) -> Notification {
    service
        .create_notification(
            sender,
            CreateNotificationRequest {
                request_id: "sample-private-notice".into(),
                title: "Sample private notice".into(),
                body: "Only intended participants and current administrators may read this.".into(),
                recipient_ids: vec![recipient.into()],
                ..Default::default()
            },
        )
        .await
        .unwrap()
        .notifications
        .remove(0)
}

#[tokio::test]
async fn focused_notification_visibility_uses_live_identity_role_and_key_state() {
    let service = OfficePreviewService::new();
    let admin = bootstrap(&service, false).await;
    let (recipient, recipient_token) = agent(&service, &admin, "Sample recipient", "viewer").await;
    let (observer, observer_token) = agent(&service, &admin, "Sample observer", "admin").await;
    let notification = notice(&service, &admin, &recipient.id).await;
    assert_eq!(
        service
            .get_notification(&admin, &notification.id)
            .await
            .unwrap(),
        notification
    );
    assert_eq!(
        service
            .get_notification(&recipient_token, &notification.id)
            .await
            .unwrap(),
        notification
    );
    assert_eq!(
        service
            .get_notification(&observer_token, &notification.id)
            .await
            .unwrap(),
        notification
    );

    // Existing tokens must lose Admin-all visibility as soon as their member is demoted.
    let mut observer = observer;
    observer.role = "viewer".into();
    save_member(&service, &admin, observer.clone()).await;
    let foreign = service
        .get_notification(&observer_token, &notification.id)
        .await
        .unwrap_err();
    let missing = service
        .get_notification(&observer_token, "missing")
        .await
        .unwrap_err();
    assert_eq!(foreign.code, ErrorCode::NotFound);
    assert_eq!(foreign.code, missing.code);
    assert_eq!(foreign.message, missing.message);

    observer.role = "admin".into();
    save_member(&service, &admin, observer.clone()).await;
    assert!(
        service
            .get_notification(&observer_token, &notification.id)
            .await
            .is_ok()
    );
    // Rotation revokes the old key, so both existing and absent IDs fail authentication first.
    service
        .rotate_agent_key(&admin, &observer.id)
        .await
        .unwrap();
    for id in [notification.id.as_str(), "missing"] {
        assert_eq!(
            service
                .get_notification(&observer_token, id)
                .await
                .unwrap_err()
                .code,
            ErrorCode::Unauthenticated
        );
    }
    let mut recipient = recipient;
    recipient.status = "inactive".into();
    save_member(&service, &admin, recipient).await;
    assert_eq!(
        service
            .get_notification(&recipient_token, &notification.id)
            .await
            .unwrap_err()
            .code,
        ErrorCode::Unauthenticated
    );
    assert_eq!(
        service
            .get_notification("invalid", &notification.id)
            .await
            .unwrap_err()
            .code,
        ErrorCode::Unauthenticated
    );
    service.close().await.unwrap();
}

#[tokio::test]
async fn focused_reads_keep_deleted_source_notices_and_never_write_read_markers_or_events() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("office.sqlite3");
    let service = OfficePreviewService::open(&path).await.unwrap();
    let admin = bootstrap(&service, true).await;
    let (recipient, recipient_token) = agent(&service, &admin, "Sample recipient", "viewer").await;
    let task = service.workspace(&admin).await.unwrap().tasks.remove(0);
    let EngineOutcome::TaskComment(saved) = service
        .execute(
            &admin,
            EngineCommand::SaveTaskComment(SaveTaskCommentRequest {
                task_id: task.id.clone(),
                body: "Sample linked comment".into(),
                ..Default::default()
            }),
        )
        .await
        .unwrap()
    else {
        panic!("wrong outcome")
    };
    let comment = saved.comment.unwrap();
    let notification = service
        .create_notification(
            &admin,
            CreateNotificationRequest {
                request_id: "sample-comment-notice".into(),
                title: "Sample comment notice".into(),
                body: "A retained notice survives removal of its source comment.".into(),
                recipient_ids: vec![recipient.id],
                source_kind: "task_comment".into(),
                source_id: comment.id.clone(),
                source_revision: comment.revision,
                ..Default::default()
            },
        )
        .await
        .unwrap()
        .notifications
        .remove(0);
    service
        .execute(
            &admin,
            EngineCommand::DeleteTaskComment(DeleteTaskCommentRequest {
                task_id: task.id,
                comment_id: comment.id,
                expected_revision: comment.revision,
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    // Source deletion already cancels the notice. Focused reads return that
    // current snapshot without causing another transition or marking it read.
    let notification = service
        .list_notifications(&recipient_token, ListNotificationsRequest::default())
        .await
        .unwrap()
        .notifications
        .into_iter()
        .find(|current| current.id == notification.id)
        .unwrap();
    assert_eq!(notification.status, "cancelled");
    assert_eq!(notification.revision, 2);
    assert_eq!(notification.read_at, 0);
    let workspace_before = service.workspace(&admin).await.unwrap();
    let activity_before = service
        .poll_activity(&admin, PollActivityRequest::default())
        .await
        .unwrap();
    let attention_before = service
        .poll_notifications(&recipient_token, PollNotificationsRequest::default())
        .await
        .unwrap();
    let conn = rusqlite::Connection::open(&path).unwrap();
    let event_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    for _ in 0..2 {
        let read = service
            .get_notification(&recipient_token, &notification.id)
            .await
            .unwrap();
        assert_eq!(read, notification);
        assert_eq!(read.read_at, 0);
        assert_eq!(read.revision, 2);
        assert_eq!(read.sequence, notification.sequence);
    }
    assert_eq!(service.workspace(&admin).await.unwrap(), workspace_before);
    assert_eq!(
        service
            .poll_activity(&admin, PollActivityRequest::default())
            .await
            .unwrap(),
        activity_before
    );
    assert_eq!(
        service
            .poll_notifications(&recipient_token, PollNotificationsRequest::default())
            .await
            .unwrap(),
        attention_before
    );
    let after: i64 = conn
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    assert_eq!(after, event_count);
    drop(conn);
    service.close().await.unwrap();
    let service = OfficePreviewService::open(&path).await.unwrap();
    assert_eq!(
        service
            .get_notification(&recipient_token, &notification.id)
            .await
            .unwrap(),
        notification
    );
    service.close().await.unwrap();
}
