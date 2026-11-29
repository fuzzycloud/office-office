use axum::http::StatusCode;
use http_body_util::BodyExt;
use office_server::{OfficePreviewService, proto::office::v1::*};
use serde_json::{Value, json};
use std::{collections::HashSet, sync::Arc};
use tower::ServiceExt;

async fn rpc(
    service: &Arc<OfficePreviewService>,
    method: &str,
    token: &str,
    body: Value,
) -> (StatusCode, Value) {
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
                .uri(format!("/rpc/office.v1.OfficeService/{method}"))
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
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn ok(service: &Arc<OfficePreviewService>, method: &str, token: &str, body: Value) -> Value {
    let (status, value) = rpc(service, method, token, body).await;
    assert_eq!(status, StatusCode::OK, "{method}: {value}");
    value
}

async fn setup(service: &Arc<OfficePreviewService>) -> BootstrapAdminResponse {
    service
        .bootstrap(BootstrapAdminRequest {
            name: "Sample administrator".into(),
            email: "review-context@example.test".into(),
            password: "sample-review-context-password-123".into(),
            workspace_name: "Sample office".into(),
            ..Default::default()
        })
        .await
        .unwrap()
}

async fn agent(service: &Arc<OfficePreviewService>, admin: &str, name: &str) -> (Value, String) {
    let saved = ok(
        service,
        "SaveMember",
        admin,
        json!({"member":{"name":name,"kind":"agent","role":"member","status":"active"}}),
    )
    .await;
    let session = ok(
        service,
        "ExchangeAgentKey",
        "",
        json!({"key":saved["secret"]}),
    )
    .await;
    (saved, session["token"].as_str().unwrap().into())
}

#[tokio::test]
async fn context_uses_exact_actor_identity_and_live_roles_without_writes_or_body_transfer() {
    let service = Arc::new(OfficePreviewService::new());
    let admin = setup(&service).await;
    let (editor, editor_token) = agent(&service, &admin.token, "Same display name").await;
    let (candidate, candidate_token) = agent(&service, &admin.token, "Same display name").await;
    let first = ok(&service, "SaveReport", &admin.token, json!({"report":{"title":"Sample review context","body":"First exact body","kind":"research","status":"draft"}})).await["report"].clone();
    let mut changed = first.clone();
    changed["body"] = json!("Second exact body");
    let second = ok(
        &service,
        "SaveReport",
        &editor_token,
        json!({"report":changed,"expectedRevision":1}),
    )
    .await["report"]
        .clone();
    assert_eq!(second["updatedBy"], candidate["member"]["name"]);
    let before = ok(&service, "GetWorkspace", &admin.token, json!({})).await;
    let context = ok(
        &service,
        "GetReportReviewContext",
        &admin.token,
        json!({"reportId":first["id"]}),
    )
    .await;
    assert_eq!(context["reportRevision"], 2);
    assert_eq!(context["latestRevision"], 2);
    assert_eq!(context["canRequestReview"], true);
    assert_eq!(
        context["eligibleReviewerIds"],
        json!([candidate["member"]["id"]])
    );
    assert!(context.get("body").is_none());
    assert!(context.get("report").is_none());
    let historical = ok(
        &service,
        "GetReportReviewContext",
        &admin.token,
        json!({"reportId":first["id"],"reportRevision":1}),
    )
    .await;
    assert_eq!(historical["reportRevision"], 1);
    assert_eq!(historical["latestRevision"], 2);
    assert!(!historical["canRequestReview"].as_bool().unwrap_or(false));
    assert!(
        historical["eligibleReviewerIds"]
            .as_array()
            .is_none_or(Vec::is_empty)
    );
    assert!(!historical["unavailableReason"].as_str().unwrap().is_empty());
    assert_eq!(
        ok(&service, "GetWorkspace", &admin.token, json!({})).await,
        before
    );
    for request in [
        json!({"reportId":"missing"}),
        json!({"reportId":first["id"],"reportRevision":999}),
    ] {
        assert_eq!(
            rpc(&service, "GetReportReviewContext", &admin.token, request)
                .await
                .0,
            StatusCode::NOT_FOUND
        );
    }
    assert_eq!(
        rpc(
            &service,
            "GetReportReviewContext",
            "",
            json!({"reportId":first["id"]})
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );

    let request = json!({"reportId":first["id"],"reportRevision":2,"reviewerIds":[candidate["member"]["id"]],"requestId":"retained-request","note":"Exact second revision"});
    let receipt = ok(
        &service,
        "RequestReportReview",
        &admin.token,
        request.clone(),
    )
    .await;
    let pending = ok(
        &service,
        "GetReportReviewContext",
        &admin.token,
        json!({"reportId":first["id"]}),
    )
    .await;
    assert_eq!(
        pending["canRequestReview"], true,
        "no candidates does not imply no write permission"
    );
    assert!(
        pending["eligibleReviewerIds"]
            .as_array()
            .is_none_or(Vec::is_empty)
    );
    let mut viewer = editor["member"].clone();
    viewer["role"] = json!("viewer");
    ok(
        &service,
        "SaveMember",
        &admin.token,
        json!({"member":viewer}),
    )
    .await;
    let read_only = ok(
        &service,
        "GetReportReviewContext",
        &editor_token,
        json!({"reportId":first["id"]}),
    )
    .await;
    assert_eq!(read_only["latestRevision"], 2);
    assert!(!read_only["canRequestReview"].as_bool().unwrap_or(false));
    assert!(
        read_only["eligibleReviewerIds"]
            .as_array()
            .is_none_or(Vec::is_empty)
    );
    let mut inactive = candidate["member"].clone();
    inactive["status"] = json!("inactive");
    ok(
        &service,
        "SaveMember",
        &admin.token,
        json!({"member":inactive}),
    )
    .await;
    let mut third = second;
    third["body"] = json!("Third body cancels the second revision request");
    ok(
        &service,
        "SaveReport",
        &admin.token,
        json!({"report":third,"expectedRevision":2}),
    )
    .await;
    assert_eq!(
        ok(&service, "RequestReportReview", &admin.token, request).await,
        receipt,
        "retained request ID replay precedes changed revision/reviewer eligibility"
    );
    assert_eq!(
        rpc(
            &service,
            "GetReportReviewContext",
            &candidate_token,
            json!({"reportId":first["id"]})
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    ok(
        &service,
        "RevokeAgentKey",
        &admin.token,
        json!({"id":editor["agentKey"]["id"]}),
    )
    .await;
    assert_eq!(
        rpc(
            &service,
            "GetReportReviewContext",
            &editor_token,
            json!({"reportId":first["id"]})
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn grouping_is_global_trimmed_case_insensitive_and_keeps_metadata_pagination_complete() {
    let service = Arc::new(OfficePreviewService::new());
    let admin = setup(&service).await;
    for (index, topic) in [
        "Zeta", " alpha ", "ALPHA", "", "  ", "Beta", "zeta", "Alpha", "beta",
    ]
    .into_iter()
    .enumerate()
    {
        ok(&service, "SaveReport", &admin.token, json!({"report":{"title":format!("Sample grouped {index}"),"body":"Never transfer this full body in lists","kind":"research","status":"published","topic":topic,"period":if index % 2 == 0 {" 2026-W02 "} else {"2026-w01"}}})).await;
    }
    let before = ok(&service, "GetWorkspace", &admin.token, json!({})).await;
    for grouping in ["", "topic", "period"] {
        let mut reports = Vec::new();
        let mut offset = 0;
        loop {
            let page = ok(
                &service,
                "ListReports",
                &admin.token,
                json!({"groupBy":grouping,"pageSize":2,"offset":offset}),
            )
            .await;
            assert_eq!(page["totalCount"], 9);
            let items = page["reports"].as_array().unwrap();
            assert!(items.len() <= 2);
            reports.extend(items.iter().cloned());
            offset = page["nextOffset"].as_u64().unwrap_or(0);
            if offset == 0 {
                break;
            }
        }
        assert_eq!(reports.len(), 9);
        assert_eq!(
            reports
                .iter()
                .map(|report| report["id"].as_str().unwrap())
                .collect::<HashSet<_>>()
                .len(),
            9
        );
        assert!(
            reports
                .iter()
                .all(|report| report["body"].as_str().unwrap_or("").is_empty())
        );
        let key = |report: &Value| -> String {
            if grouping.is_empty() {
                String::new()
            } else {
                report[grouping]
                    .as_str()
                    .unwrap_or("")
                    .trim()
                    .to_lowercase()
            }
        };
        for pair in reports.windows(2) {
            let left = key(&pair[0]);
            let right = key(&pair[1]);
            assert!((left.is_empty(), &left) <= (right.is_empty(), &right));
            if left == right {
                let time = |report: &Value| {
                    report["updatedAt"]
                        .as_str()
                        .unwrap()
                        .parse::<i64>()
                        .unwrap()
                };
                assert!(time(&pair[0]) >= time(&pair[1]));
                if time(&pair[0]) == time(&pair[1]) {
                    assert!(pair[0]["id"].as_str().unwrap() < pair[1]["id"].as_str().unwrap());
                }
            }
        }
        if grouping == "topic" {
            assert_eq!(
                reports.iter().map(key).collect::<Vec<_>>(),
                [
                    "alpha", "alpha", "alpha", "beta", "beta", "zeta", "zeta", "", ""
                ]
            );
        }
    }
    assert_eq!(
        rpc(
            &service,
            "ListReports",
            &admin.token,
            json!({"groupBy":"unknown"})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        ok(&service, "GetWorkspace", &admin.token, json!({})).await,
        before
    );
}
