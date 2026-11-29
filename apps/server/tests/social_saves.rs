use axum::http::StatusCode;
use http_body_util::BodyExt;
use office_server::{OfficePreviewService, proto::office::v1::*};
use serde_json::{Value, json};
use std::sync::Arc;
use tower::ServiceExt;

async fn rpc(service: &Arc<OfficePreviewService>, token: &str, body: Value) -> (StatusCode, Value) {
    let app = axum::Router::new().nest_service(
        "/rpc",
        service
            .clone()
            .register(connectrpc::Router::new())
            .into_axum_service(),
    );
    let response = app
        .oneshot(
            axum::http::Request::builder()
                .method("POST")
                .uri("/rpc/office.v1.OfficeService/SavePost")
                .header("content-type", "application/json")
                .header("connect-protocol-version", "1")
                .header("authorization", format!("Bearer {token}"))
                .body(axum::body::Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap())
}

#[tokio::test]
async fn optional_guard_presence_distinguishes_legacy_saves_and_replays_exact_version_receipts() {
    let service = Arc::new(OfficePreviewService::new());
    let admin = service
        .bootstrap(BootstrapAdminRequest {
            name: "Sample social admin".into(),
            email: "social-http@example.test".into(),
            password: "sample-social-http-password-123".into(),
            workspace_name: "Sample office".into(),
            load_demo_data: true,
            ..Default::default()
        })
        .await
        .unwrap();
    let workspace = service.workspace(&admin.token).await.unwrap();
    let channel = workspace.connections[0].id.clone();
    let id = uuid::Uuid::new_v4().to_string();
    let post = json!({"id":id,"connectionId":channel,"content":" Sample exact content ","status":"draft","revision":999,"authorId":"untrusted-audit-field"});
    let create = json!({"post":post,"expectedRevision":0});
    let (status, first) = rpc(&service, &admin.token, create.clone()).await;
    assert_eq!(status, StatusCode::OK, "{first}");
    assert_eq!(first["post"]["revision"], 1);
    assert_eq!(first["post"]["content"], " Sample exact content ");
    assert_eq!(first["post"]["authorId"], admin.user.clone().unwrap().id);
    let second_request = json!({"post":{"id":id,"connectionId":channel,"content":"Sample next content","status":"draft","revision":0},"expectedRevision":1});
    let (status, second) = rpc(&service, &admin.token, second_request.clone()).await;
    assert_eq!(status, StatusCode::OK, "{second}");
    assert_eq!(second["post"]["revision"], 2);
    let (status, third) = rpc(&service, &admin.token, json!({"post":{"id":id,"connectionId":channel,"content":"Sample latest content","status":"draft"},"expectedRevision":2})).await;
    assert_eq!(status, StatusCode::OK, "{third}");
    assert_eq!(third["post"]["revision"], 3);
    let current = service.workspace(&admin.token).await.unwrap();
    let feed = service
        .poll_activity(&admin.token, PollActivityRequest::default())
        .await
        .unwrap();
    assert_eq!(
        rpc(&service, &admin.token, create.clone()).await,
        (StatusCode::OK, first)
    );
    assert_eq!(
        rpc(&service, &admin.token, second_request).await,
        (StatusCode::OK, second)
    );
    for (body, expected) in [
        (
            json!({"post":{"id":id,"connectionId":channel,"content":"Different stale content","status":"draft"},"expectedRevision":1}),
            StatusCode::CONFLICT,
        ),
        (
            json!({"post":{"id":id,"connectionId":channel,"content":"Trimmed create is a different intent","status":"draft"},"expectedRevision":0}),
            StatusCode::CONFLICT,
        ),
        (
            json!({"post":{"connectionId":channel,"content":"No guarded ID","status":"draft"},"expectedRevision":0}),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({"post":{"id":"not-a-uuid","connectionId":channel,"content":"Invalid guarded ID","status":"draft"},"expectedRevision":0}),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({"post":{"id":uuid::Uuid::new_v4().to_string(),"connectionId":channel,"content":"Unknown legacy ID","status":"draft"}}),
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (status, result) = rpc(&service, &admin.token, body).await;
        assert_eq!(status, expected, "{result}");
    }
    assert_eq!(service.workspace(&admin.token).await.unwrap(), current);
    assert_eq!(
        service
            .poll_activity(&admin.token, PollActivityRequest::default())
            .await
            .unwrap(),
        feed
    );
    let post_feed = service
        .list_activity(
            &admin.token,
            ListActivityRequest {
                source_kind: "post".into(),
                source_id: id.clone(),
                ..Default::default()
            },
        )
        .await
        .unwrap();
    let mut versions: Vec<_> = post_feed
        .entries
        .iter()
        .map(|entry| entry.source_revision)
        .collect();
    versions.sort_unstable();
    assert_eq!(versions, [1, 2, 3]);
    // Omission remains an unconditional legacy update; explicit zero is creation,
    // and record.revision/audit fields do not override the request's guard.
    let (status, fourth) = rpc(&service, &admin.token, json!({"post":{"id":id,"connectionId":channel,"content":"Sample legacy update","status":"draft","revision":0}})).await;
    assert_eq!(status, StatusCode::OK, "{fourth}");
    assert_eq!(fourth["post"]["revision"], 4);
    let (status, legacy) = rpc(
        &service,
        &admin.token,
        json!({"post":{"connectionId":channel,"content":"Sample legacy create","status":"draft"}}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{legacy}");
    assert_eq!(legacy["post"]["revision"], 1);
    assert_ne!(legacy["post"]["id"], id);
}
