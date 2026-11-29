use super::*;

async fn bootstrap(service: &OfficePreviewService) -> String {
    service
        .bootstrap(BootstrapAdminRequest {
            name: "Admin".into(),
            email: "admin@example.test".into(),
            password: "sample-password-123".into(),
            workspace_name: "Office".into(),
            ..Default::default()
        })
        .await
        .unwrap()
        .token
}

async fn save_project(
    service: &OfficePreviewService,
    token: &str,
    project: Project,
) -> Result<Project, ConnectError> {
    let EngineOutcome::Project(response) = service
        .execute(
            token,
            EngineCommand::SaveProject(SaveProjectRequest {
                project: Some(project).into(),
                ..Default::default()
            }),
        )
        .await?
    else {
        unreachable!()
    };
    Ok(response.project.unwrap())
}
async fn save_board(
    service: &OfficePreviewService,
    token: &str,
    board: Board,
) -> Result<Board, ConnectError> {
    let EngineOutcome::Board(response) = service
        .execute(
            token,
            EngineCommand::SaveBoard(SaveBoardRequest {
                board: Some(board).into(),
                ..Default::default()
            }),
        )
        .await?
    else {
        unreachable!()
    };
    Ok(response.board.unwrap())
}
async fn save_task(
    service: &OfficePreviewService,
    token: &str,
    task: Task,
) -> Result<Task, ConnectError> {
    let EngineOutcome::Task(response) = service
        .execute(
            token,
            EngineCommand::SaveTask(SaveTaskRequest {
                task: Some(task).into(),
                ..Default::default()
            }),
        )
        .await?
    else {
        unreachable!()
    };
    Ok(response.task.unwrap())
}
async fn records(service: &OfficePreviewService, token: &str) -> (Project, Board, Task) {
    let project = save_project(
        service,
        token,
        Project {
            name: "Sample project".into(),
            status: "active".into(),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    let board = service
        .workspace(token)
        .await
        .unwrap()
        .boards
        .into_iter()
        .find(|board| board.project_id == project.id)
        .unwrap();
    let task = save_task(
        service,
        token,
        Task {
            title: "Sample task".into(),
            project_id: project.id.clone(),
            board_id: board.id.clone(),
            column: board.columns[0].clone(),
            priority: "medium".into(),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    (project, board, task)
}
fn conflict<T: std::fmt::Debug>(result: Result<T, ConnectError>) {
    assert_eq!(result.unwrap_err().code, connectrpc::ErrorCode::Aborted);
}

#[test]
fn revision_validation_rejects_nonzero_creation_stale_missing_and_overflow() {
    assert_eq!(next_revision(0, None).unwrap(), 1);
    assert_eq!(next_revision(7, Some(7)).unwrap(), 8);
    for (observed, current) in [
        (1, None),
        (0, Some(1)),
        (1, Some(2)),
        (u32::MAX, Some(u32::MAX)),
    ] {
        conflict(next_revision(observed, current));
    }
}

#[tokio::test]
async fn human_and_ai_share_record_conflicts_without_side_effects() {
    let service = OfficePreviewService::new();
    let token = bootstrap(&service).await;
    let (project, board, task) = records(&service, &token).await;
    assert_eq!((project.revision, board.revision, task.revision), (1, 1, 1));
    let EngineOutcome::Member(ai) = service
        .execute(
            &token,
            EngineCommand::SaveMember(SaveMemberRequest {
                member: Some(Member {
                    name: "Sample agent".into(),
                    kind: "agent".into(),
                    role: "member".into(),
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
    let ai_token = service.exchange_agent_key(&ai.secret).await.unwrap().token;
    let saved_project = save_project(
        &service,
        &ai_token,
        Project {
            name: "AI project update".into(),
            ..project.clone()
        },
    )
    .await
    .unwrap();
    let saved_board = service
        .agent_save_board(
            &ai_token,
            Board {
                name: "AI board update".into(),
                ..board.clone()
            },
        )
        .await
        .unwrap();
    let saved_task = service
        .agent_save_task(
            &ai_token,
            Task {
                title: "AI task update".into(),
                ..task.clone()
            },
        )
        .await
        .unwrap();
    assert_eq!(
        (
            saved_project.revision,
            saved_board.revision,
            saved_task.revision
        ),
        (2, 2, 2)
    );
    let before = service.workspace(&token).await.unwrap();
    let activity_before = service
        .poll_activity(&token, PollActivityRequest::default())
        .await
        .unwrap();
    let attention_before = service
        .poll_notifications(&ai_token, PollNotificationsRequest::default())
        .await
        .unwrap();
    for missing in [false, true] {
        conflict(
            save_project(
                &service,
                &token,
                Project {
                    revision: if missing { 0 } else { project.revision },
                    ..project.clone()
                },
            )
            .await,
        );
        conflict(
            save_board(
                &service,
                &token,
                Board {
                    revision: if missing { 0 } else { board.revision },
                    ..board.clone()
                },
            )
            .await,
        );
        conflict(
            save_task(
                &service,
                &token,
                Task {
                    revision: if missing { 0 } else { task.revision },
                    ..task.clone()
                },
            )
            .await,
        );
    }
    assert_eq!(service.workspace(&token).await.unwrap(), before);
    assert_eq!(
        service
            .poll_activity(&token, PollActivityRequest::default())
            .await
            .unwrap(),
        activity_before
    );
    assert_eq!(
        service
            .poll_notifications(&ai_token, PollNotificationsRequest::default())
            .await
            .unwrap(),
        attention_before
    );
    assert_eq!(
        service.get_project(&token, &project.id).await.unwrap(),
        saved_project
    );
    assert_eq!(
        service.get_board(&token, &board.id).await.unwrap(),
        saved_board
    );
    assert!(service.get_project("invalid", &project.id).await.is_err());
    assert!(service.get_board(&token, "missing").await.is_err());
    service.close().await.unwrap();
}

#[test]
fn legacy_revision_normalization_checks_mixed_sequences_without_touching_other_events() {
    let mut events = vec![
        Event::Project(Project {
            id: "p".into(),
            ..Default::default()
        }),
        Event::Board(Board {
            id: "b".into(),
            ..Default::default()
        }),
        Event::Project(Project {
            id: "p".into(),
            ..Default::default()
        }),
        Event::Project(Project {
            id: "p".into(),
            revision: 3,
            ..Default::default()
        }),
        Event::Task(Task {
            id: "t".into(),
            ..Default::default()
        }),
    ];
    normalize_legacy_record_revisions(&mut events).unwrap();
    let revisions: Vec<u32> = events
        .iter()
        .map(|event| match event {
            Event::Project(v) => v.revision,
            Event::Board(v) => v.revision,
            Event::Task(v) => v.revision,
            _ => unreachable!(),
        })
        .collect();
    assert_eq!(revisions, [1, 1, 2, 3, 1]);
    // The normalizer is idempotent and rejects explicit version gaps or regressions.
    normalize_legacy_record_revisions(&mut events).unwrap();
    events.push(Event::Task(Task {
        id: "t".into(),
        revision: 3,
        ..Default::default()
    }));
    assert!(normalize_legacy_record_revisions(&mut events).is_err());
}

#[tokio::test]
async fn legacy_journal_remains_unchanged_while_versions_survive_updates_and_restarts() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("office.sqlite3");
    let service = OfficePreviewService::open(&path).await.unwrap();
    let token = bootstrap(&service).await;
    let (project, board, task) = records(&service, &token).await;
    save_project(
        &service,
        &token,
        Project {
            name: "Second project event".into(),
            ..project.clone()
        },
    )
    .await
    .unwrap();
    save_board(
        &service,
        &token,
        Board {
            name: "Second board event".into(),
            ..board.clone()
        },
    )
    .await
    .unwrap();
    save_task(
        &service,
        &token,
        Task {
            title: "Second task event".into(),
            ..task.clone()
        },
    )
    .await
    .unwrap();
    service.close().await.unwrap();
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute("UPDATE events SET payload=json_remove(payload, '$.revision') WHERE event_type IN ('project','board','task')", []).unwrap();
    let old_payloads: Vec<(i64, String)> = conn.prepare("SELECT sequence,payload FROM events WHERE event_type IN ('project','board','task') ORDER BY sequence").unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?))).unwrap().map(Result::unwrap).collect();
    drop(conn);
    let service = OfficePreviewService::open(&path).await.unwrap();
    let current = service.workspace(&token).await.unwrap();
    assert_eq!(
        (
            current.projects[0].revision,
            current.boards[0].revision,
            current.tasks[0].revision
        ),
        (2, 2, 2)
    );
    conflict(
        save_task(
            &service,
            &token,
            Task {
                revision: 0,
                ..current.tasks[0].clone()
            },
        )
        .await,
    );
    let project = save_project(&service, &token, current.projects[0].clone())
        .await
        .unwrap();
    let board = save_board(&service, &token, current.boards[0].clone())
        .await
        .unwrap();
    let task = save_task(&service, &token, current.tasks[0].clone())
        .await
        .unwrap();
    assert_eq!(
        service.get_project(&token, &project.id).await.unwrap(),
        project
    );
    assert_eq!(service.get_board(&token, &board.id).await.unwrap(), board);
    assert_eq!(service.get_task(&token, &task.id).await.unwrap(), task);
    service.close().await.unwrap();
    let service = OfficePreviewService::open(&path).await.unwrap();
    assert_eq!(
        service
            .get_project(&token, &project.id)
            .await
            .unwrap()
            .revision,
        3
    );
    assert_eq!(
        service.get_board(&token, &board.id).await.unwrap().revision,
        3
    );
    assert_eq!(
        service.get_task(&token, &task.id).await.unwrap().revision,
        3
    );
    service.close().await.unwrap();
    let conn = rusqlite::Connection::open(&path).unwrap();
    for (sequence, payload) in old_payloads {
        let actual: String = conn
            .query_row(
                "SELECT payload FROM events WHERE sequence=?1",
                [sequence],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(actual, payload);
    }
}

#[tokio::test]
async fn failed_durable_record_updates_roll_back_versions_and_all_projected_effects() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("office.sqlite3");
    let service = OfficePreviewService::open(&path).await.unwrap();
    let token = bootstrap(&service).await;
    let (project, board, task) = records(&service, &token).await;
    let before = service.workspace(&token).await.unwrap();
    let conn = rusqlite::Connection::open(&path).unwrap();
    let before_events: i64 = conn
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    conn.execute_batch("CREATE TRIGGER fail_record BEFORE INSERT ON events WHEN NEW.event_type IN ('project','board','task') BEGIN SELECT RAISE(ABORT, 'forced record failure'); END;").unwrap();
    assert!(
        save_project(
            &service,
            &token,
            Project {
                name: "Unsaved".into(),
                ..project
            }
        )
        .await
        .is_err()
    );
    assert!(
        save_board(
            &service,
            &token,
            Board {
                name: "Unsaved".into(),
                ..board
            }
        )
        .await
        .is_err()
    );
    assert!(
        save_task(
            &service,
            &token,
            Task {
                title: "Unsaved".into(),
                ..task
            }
        )
        .await
        .is_err()
    );
    assert_eq!(service.workspace(&token).await.unwrap(), before);
    let after_events: i64 = conn
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    assert_eq!(after_events, before_events);
    drop(conn);
    service.close().await.unwrap();
    let service = OfficePreviewService::open(&path).await.unwrap();
    assert_eq!(service.workspace(&token).await.unwrap(), before);
    service.close().await.unwrap();
}

#[tokio::test]
async fn conversion_returns_final_revision_and_comments_do_not_conflict_with_task_edits() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("office.sqlite3");
    let service = OfficePreviewService::open(&path).await.unwrap();
    let token = bootstrap(&service).await;
    let (project, board, _) = records(&service, &token).await;
    let message = service
        .save_project_message(
            &token,
            SaveProjectMessageRequest {
                message: Some(ProjectMessage {
                    project_id: project.id.clone(),
                    body: "Sample source".into(),
                    ..Default::default()
                })
                .into(),
                ..Default::default()
            },
        )
        .await
        .unwrap()
        .message
        .unwrap();
    let request = CreateTaskFromMessageRequest {
        message_id: message.id,
        expected_revision: message.revision,
        task: Some(Task {
            project_id: project.id,
            board_id: board.id,
            column: board.columns[0].clone(),
            title: "Sample converted".into(),
            priority: "medium".into(),
            ..Default::default()
        })
        .into(),
        ..Default::default()
    };
    let EngineOutcome::CreateTaskFromMessage(converted) = service
        .execute(
            &token,
            EngineCommand::CreateTaskFromMessage(request.clone()),
        )
        .await
        .unwrap()
    else {
        unreachable!()
    };
    let task = converted.task.unwrap();
    assert_eq!(task.revision, 2);
    assert_eq!(service.get_task(&token, &task.id).await.unwrap(), task);
    let EngineOutcome::CreateTaskFromMessage(retried) = service
        .execute(
            &token,
            EngineCommand::CreateTaskFromMessage(request.clone()),
        )
        .await
        .unwrap()
    else {
        unreachable!()
    };
    assert_eq!(retried.task.unwrap(), task);
    service.close().await.unwrap();
    let service = OfficePreviewService::open(&path).await.unwrap();
    let before_retry = service.workspace(&token).await.unwrap();
    let conn = rusqlite::Connection::open(&path).unwrap();
    let events_before: i64 = conn
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    let EngineOutcome::CreateTaskFromMessage(restarted_retry) = service
        .execute(&token, EngineCommand::CreateTaskFromMessage(request))
        .await
        .unwrap()
    else {
        unreachable!()
    };
    assert_eq!(restarted_retry.task.unwrap(), task);
    assert_eq!(service.workspace(&token).await.unwrap(), before_retry);
    let events_after: i64 = conn
        .query_row("SELECT COUNT(*) FROM events", [], |row| row.get(0))
        .unwrap();
    assert_eq!(
        events_after, events_before,
        "conversion retry after restart must append no events"
    );
    drop(conn);
    service
        .execute(
            &token,
            EngineCommand::SaveTaskComment(SaveTaskCommentRequest {
                task_id: task.id.clone(),
                body: "Sample comment".into(),
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    let with_comment = service.get_task(&token, &task.id).await.unwrap();
    assert_eq!(with_comment.revision, task.revision);
    assert_eq!(with_comment.comment_count, 1);
    let saved = save_task(
        &service,
        &token,
        Task {
            title: "Edited after comment".into(),
            ..task
        },
    )
    .await
    .unwrap();
    assert_eq!((saved.revision, saved.comment_count), (3, 1));
    service.close().await.unwrap();
    let service = OfficePreviewService::open(&path).await.unwrap();
    assert_eq!(service.get_task(&token, &saved.id).await.unwrap(), saved);
    service.close().await.unwrap();
}
