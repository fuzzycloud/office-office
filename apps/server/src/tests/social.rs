use super::*;

async fn setup(service: &OfficePreviewService) -> (String, String) {
    let session = service
        .bootstrap(BootstrapAdminRequest {
            name: "Sample social admin".into(),
            email: "social-tests@example.test".into(),
            password: "sample-social-tests-password-123".into(),
            workspace_name: "Sample office".into(),
            load_demo_data: true,
            ..Default::default()
        })
        .await
        .unwrap();
    let channel = service.workspace(&session.token).await.unwrap().connections[0]
        .id
        .clone();
    (session.token, channel)
}

async fn save(
    service: &OfficePreviewService,
    token: &str,
    post: ScheduledPost,
    expected: Option<u32>,
) -> Result<ScheduledPost, ConnectError> {
    let EngineOutcome::Post(response) = service
        .execute(
            token,
            EngineCommand::SavePost(SavePostRequest {
                post: Some(post).into(),
                expected_revision: expected,
                ..Default::default()
            }),
        )
        .await?
    else {
        unreachable!()
    };
    Ok(response.post.unwrap())
}

fn draft(channel: &str) -> ScheduledPost {
    ScheduledPost {
        id: id(),
        connection_id: channel.into(),
        content: " Sample post content is retained exactly. ".into(),
        status: "draft".into(),
        ..Default::default()
    }
}

#[test]
fn post_normalization_is_per_id_checked_and_does_not_change_legacy_feed_versions() {
    let mut events = vec![
        Event::Post(ScheduledPost {
            id: "first".into(),
            ..Default::default()
        }),
        Event::Post(ScheduledPost {
            id: "second".into(),
            ..Default::default()
        }),
        Event::FeedEntry(ActivityEntry {
            source_revision: 0,
            ..Default::default()
        }),
        Event::Post(ScheduledPost {
            id: "first".into(),
            revision: 2,
            ..Default::default()
        }),
        Event::Post(ScheduledPost {
            id: "second".into(),
            ..Default::default()
        }),
    ];
    revisions::normalize_legacy_record_revisions(&mut events).unwrap();
    let versions: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            Event::Post(post) => Some(post.revision),
            _ => None,
        })
        .collect();
    assert_eq!(versions, [1, 1, 2, 2]);
    assert!(matches!(&events[2], Event::FeedEntry(entry) if entry.source_revision == 0));
    revisions::normalize_legacy_record_revisions(&mut events).unwrap();
    events.push(Event::Post(ScheduledPost {
        id: "first".into(),
        revision: 4,
        ..Default::default()
    }));
    assert!(revisions::normalize_legacy_record_revisions(&mut events).is_err());
}

#[tokio::test]
async fn post_revision_overflow_rejects_guarded_and_legacy_writes_without_events() {
    let mut actor = WorkspaceActor::new();
    let session = actor
        .bootstrap(BootstrapAdminRequest {
            name: "Sample admin".into(),
            email: "social-overflow@example.test".into(),
            password: "sample-overflow-password-123".into(),
            workspace_name: "Office".into(),
            load_demo_data: true,
            ..Default::default()
        })
        .await
        .unwrap();
    let mut post = actor.state.posts[0].clone();
    post.revision = u32::MAX;
    actor.state.posts[0] = post.clone();
    let log = actor.log.len();
    let history = actor.state.post_history.clone();
    for expected in [Some(u32::MAX), None] {
        let error = actor
            .save_post(
                session.token.clone(),
                SavePostRequest {
                    post: Some(post.clone()).into(),
                    expected_revision: expected,
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(error.code, connectrpc::ErrorCode::Aborted);
        assert_eq!(actor.state.posts[0], post);
        assert_eq!(actor.state.post_history, history);
        assert_eq!(actor.log.len(), log);
    }
}

#[tokio::test]
async fn failed_post_transaction_rolls_back_history_and_retry_is_durable_exactly_once() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("social.sqlite3");
    let service = OfficePreviewService::open(&path).await.unwrap();
    let (token, channel) = setup(&service).await;
    let post = draft(&channel);
    let before = service.workspace(&token).await.unwrap();
    let before_feed = service
        .poll_activity(&token, PollActivityRequest::default())
        .await
        .unwrap();
    let database = rusqlite::Connection::open(&path).unwrap();
    database.execute_batch("CREATE TRIGGER fail_post BEFORE INSERT ON events WHEN NEW.event_type = 'post' BEGIN SELECT RAISE(ABORT, 'sample post transaction failure'); END;").unwrap();
    let count: i64 = database
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    assert!(save(&service, &token, post.clone(), Some(0)).await.is_err());
    assert_eq!(service.workspace(&token).await.unwrap(), before);
    assert_eq!(
        service
            .poll_activity(&token, PollActivityRequest::default())
            .await
            .unwrap(),
        before_feed
    );
    assert_eq!(
        database
            .query_row("SELECT COUNT(*) FROM events", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        count
    );
    database.execute_batch("DROP TRIGGER fail_post;").unwrap();
    let first = save(&service, &token, post.clone(), Some(0)).await.unwrap();
    assert_eq!(first.revision, 1);
    assert_eq!(first.content, post.content);
    let after = service.workspace(&token).await.unwrap();
    let after_feed = service
        .poll_activity(&token, PollActivityRequest::default())
        .await
        .unwrap();
    let committed: i64 = database
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    assert_eq!(
        save(&service, &token, post.clone(), Some(0)).await.unwrap(),
        first
    );
    assert_eq!(service.workspace(&token).await.unwrap(), after);
    assert_eq!(
        service
            .poll_activity(&token, PollActivityRequest::default())
            .await
            .unwrap(),
        after_feed
    );
    service.close().await.unwrap();
    drop(service);
    drop(database);
    let service = OfficePreviewService::open(&path).await.unwrap();
    assert_eq!(save(&service, &token, post, Some(0)).await.unwrap(), first);
    assert_eq!(service.workspace(&token).await.unwrap(), after);
    service.close().await.unwrap();
    let database = rusqlite::Connection::open(&path).unwrap();
    assert_eq!(
        database
            .query_row("SELECT COUNT(*) FROM events", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        committed
    );
}

#[tokio::test]
async fn legacy_post_journal_is_not_rewritten_and_original_retry_survives_later_updates() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("legacy-social.sqlite3");
    let service = OfficePreviewService::open(&path).await.unwrap();
    let (token, channel) = setup(&service).await;
    let post = draft(&channel);
    let first = save(&service, &token, post.clone(), Some(0)).await.unwrap();
    let second = save(
        &service,
        &token,
        ScheduledPost {
            content: "Sample second version".into(),
            ..first.clone()
        },
        Some(1),
    )
    .await
    .unwrap();
    service.close().await.unwrap();
    drop(service);
    let database = rusqlite::Connection::open(&path).unwrap();
    database
        .execute(
            "UPDATE events SET payload=json_remove(payload, '$.revision') WHERE event_type='post'",
            [],
        )
        .unwrap();
    let old: Vec<(i64, String)> = database
        .prepare("SELECT sequence,payload FROM events WHERE event_type='post' ORDER BY sequence")
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    drop(database);
    let service = OfficePreviewService::open(&path).await.unwrap();
    assert_eq!(
        service
            .workspace(&token)
            .await
            .unwrap()
            .posts
            .iter()
            .find(|item| item.id == post.id)
            .unwrap(),
        &second
    );
    assert_eq!(
        save(&service, &token, post.clone(), Some(0)).await.unwrap(),
        first
    );
    let third = save(
        &service,
        &token,
        ScheduledPost {
            content: "Sample legacy blind update".into(),
            revision: 0,
            ..second.clone()
        },
        None,
    )
    .await
    .unwrap();
    assert_eq!(third.revision, 3);
    assert_eq!(
        save(&service, &token, post.clone(), Some(0)).await.unwrap(),
        first
    );
    assert_eq!(
        save(
            &service,
            &token,
            ScheduledPost {
                content: second.content.clone(),
                ..first.clone()
            },
            Some(1)
        )
        .await
        .unwrap(),
        second
    );
    service.close().await.unwrap();
    drop(service);
    let service = OfficePreviewService::open(&path).await.unwrap();
    assert_eq!(save(&service, &token, post, Some(0)).await.unwrap(), first);
    assert_eq!(
        service
            .workspace(&token)
            .await
            .unwrap()
            .posts
            .iter()
            .find(|item| item.id == third.id)
            .unwrap(),
        &third
    );
    service.close().await.unwrap();
    let database = rusqlite::Connection::open(&path).unwrap();
    for (sequence, payload) in old {
        assert_eq!(
            database
                .query_row(
                    "SELECT payload FROM events WHERE sequence=?1",
                    [sequence],
                    |row| row.get::<_, String>(0)
                )
                .unwrap(),
            payload
        );
    }
}
