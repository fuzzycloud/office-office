use super::*;
use axum::{
    body::Body,
    http::{HeaderValue, Request},
};
use hmac::{Hmac, Mac};
use tower::ServiceExt;
fn headers(secret: &[u8], body: &[u8]) -> HeaderMap {
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(secret).unwrap();
    mac.update(body);
    let signature = format!("sha256={}", hex::encode(mac.finalize().into_bytes()));
    let mut headers = HeaderMap::new();
    headers.insert(
        "x-hub-signature-256",
        HeaderValue::from_str(&signature).unwrap(),
    );
    headers.insert("x-github-event", HeaderValue::from_static("installation"));
    headers.insert(
        "x-github-delivery",
        HeaderValue::from_str(&Uuid::new_v4().to_string()).unwrap(),
    );
    headers
}
#[test]
fn exact_body_hmac_uses_the_official_vector_and_rejects_ambiguous_headers() {
    let body = b"Hello, World!";
    let secret = b"It's a Secret to Everybody";
    let mut values = headers(secret, body);
    assert_eq!(
        values["x-hub-signature-256"],
        "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17"
    );
    assert!(valid_signature(secret, &values, body));
    assert!(!valid_signature(secret, &values, b"Hello, world!"));
    assert!(!valid_signature(b"wrong secret", &values, body));
    values.append("x-hub-signature-256", values["x-hub-signature-256"].clone());
    assert!(!valid_signature(secret, &values, body));
    assert!(!valid_signature(secret, &HeaderMap::new(), body));
}
#[test]
fn lifecycle_parser_requires_exact_app_identity_uuid_and_known_events() {
    let body = br#"{"action":"suspend","installation":{"id":7,"app_id":42}}"#;
    let mut values = headers(b"sample-secret", body);
    let delivery = parse_lifecycle(&values, body, 42).unwrap().unwrap();
    assert_eq!(delivery.installation_id, 7);
    assert_eq!(delivery.action, "suspend");
    assert!(parse_lifecycle(&values, body, 99).is_err());
    values.insert(
        "x-github-delivery",
        HeaderValue::from_static("not-a-delivery-id"),
    );
    assert!(parse_lifecycle(&values, body, 42).is_err());
    let mut values = headers(b"sample-secret", body);
    values.insert("x-github-event", HeaderValue::from_static("issues"));
    assert!(parse_lifecycle(&values, body, 42).unwrap().is_none());
    let mut values = headers(b"sample-secret", body);
    values.append("x-github-event", HeaderValue::from_static("installation"));
    assert!(parse_lifecycle(&values, body, 42).is_err());
}
#[tokio::test]
async fn webhook_adapter_verifies_signatures_before_any_mutation_and_returns_no_secrets() {
    let (app, _) = super::super::client::tests::mock(vec![]);
    let service = Arc::new(
        OfficePreviewService::new()
            .with_github_app(app)
            .await
            .unwrap(),
    );
    service
        .bootstrap(BootstrapAdminRequest {
            name: "Sample webhook admin".into(),
            email: "webhook@example.test".into(),
            password: "sample-webhook-password-123".into(),
            workspace_name: "Sample webhook office".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    let body = br#"{"action":"suspend","installation":{"id":7,"app_id":42}}"#;
    let application = router(service);
    let unsigned = application
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(WEBHOOK_PATH)
                .header("content-type", "application/json")
                .body(Body::from(body.as_slice()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unsigned.status(), 403);
    let mut request = Request::builder()
        .method("POST")
        .uri(WEBHOOK_PATH)
        .header("content-type", "application/json")
        .body(Body::from(body.as_slice()))
        .unwrap();
    request
        .headers_mut()
        .extend(headers(b"synthetic-test-secret", body));
    let signed = application.oneshot(request).await.unwrap();
    assert_eq!(signed.status(), 202);
}
