//! Signed GitHub installation lifecycle deliveries; issue ingestion is separate.
use super::*;
use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
};
use hmac::{Hmac, Mac};
use serde::Deserialize;
const MAX_WEBHOOK_BYTES: usize = 25 * 1024 * 1024;
pub fn router(service: Arc<OfficePreviewService>) -> Router {
    Router::new()
        .route(WEBHOOK_PATH, post(receive))
        .layer(DefaultBodyLimit::max(MAX_WEBHOOK_BYTES))
        .with_state(service)
}
fn single_header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut values = headers.get_all(name).iter();
    let value = values.next()?.to_str().ok()?;
    if values.next().is_some() {
        return None;
    }
    Some(value)
}
pub(super) fn valid_signature(secret: &[u8], headers: &HeaderMap, body: &[u8]) -> bool {
    let Some(value) = single_header(headers, "x-hub-signature-256") else {
        return false;
    };
    let Some(digest) = value.strip_prefix("sha256=") else {
        return false;
    };
    if secret.is_empty() || digest.len() != 64 {
        return false;
    }
    let Ok(expected) = hex::decode(digest) else {
        return false;
    };
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(secret) else {
        return false;
    };
    mac.update(body);
    mac.verify_slice(&expected).is_ok()
}
#[derive(Deserialize)]
struct InstallationIdentity {
    id: u64,
    app_id: u64,
}
#[derive(Deserialize)]
struct RepositoryIdentity {
    id: u64,
}
#[derive(Deserialize)]
struct Payload {
    repository_selection: Option<String>,
    action: String,
    installation: InstallationIdentity,
    #[serde(default)]
    repositories_added: Vec<RepositoryIdentity>,
    #[serde(default)]
    repositories_removed: Vec<RepositoryIdentity>,
}
pub(super) fn parse_lifecycle(
    headers: &HeaderMap,
    body: &[u8],
    app_id: u64,
) -> Result<Option<Lifecycle>, ConnectError> {
    let event = single_header(headers, "x-github-event")
        .ok_or_else(|| bad("A single GitHub event header is required."))?;
    let delivery = single_header(headers, "x-github-delivery")
        .and_then(|value| Uuid::parse_str(value).ok())
        .ok_or_else(|| bad("A valid GitHub delivery ID is required."))?;
    if !["installation", "installation_repositories"].contains(&event) {
        return Ok(None);
    }
    let payload: Payload =
        serde_json::from_slice(body).map_err(|_| bad("Invalid GitHub lifecycle payload."))?;
    if payload.installation.id == 0 || payload.installation.app_id != app_id {
        return Err(denied());
    }
    let action = payload.action.as_str();
    if !(event == "installation"
        && [
            "created",
            "deleted",
            "suspend",
            "unsuspend",
            "new_permissions_accepted",
        ]
        .contains(&action)
        || event == "installation_repositories" && ["added", "removed"].contains(&action))
    {
        return Ok(None);
    }
    let ids = if action == "removed" {
        payload.repositories_removed
    } else {
        payload.repositories_added
    };
    if ids.len() > 100_000
        || ids.iter().any(|repo| repo.id == 0)
        || event == "installation_repositories"
            && !payload
                .repository_selection
                .as_deref()
                .is_some_and(|selection| ["all", "selected"].contains(&selection))
    {
        return Err(bad("Invalid repository access change."));
    }
    Ok(Some(Lifecycle {
        id: delivery.to_string(),
        digest: sha256_bytes(body),
        app_id,
        installation_id: payload.installation.id,
        event: event.into(),
        action: payload.action,
        repository_ids: ids.into_iter().map(|repo| repo.id).collect(),
        repository_selection: payload.repository_selection,
    }))
}
fn sha256_bytes(body: &[u8]) -> String {
    format!("{:x}", Sha256::digest(body))
}
async fn receive(
    State(service): State<Arc<OfficePreviewService>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(app) = &service.github_app else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({"error":"GitHub App is not configured."})),
        )
            .into_response();
    };
    if !valid_signature(app.webhook_secret(), &headers, &body) {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({"error":"Invalid GitHub signature."})),
        )
            .into_response();
    }
    if !single_header(&headers, "content-type").is_some_and(|value| {
        value
            .split(';')
            .next()
            .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("application/json"))
    }) {
        return (
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Json(serde_json::json!({"error":"GitHub deliveries must use JSON."})),
        )
            .into_response();
    }
    let delivery = match parse_lifecycle(&headers, &body, app.app_id()) {
        Ok(Some(delivery)) => delivery,
        Ok(None) => {
            return (
                StatusCode::ACCEPTED,
                Json(serde_json::json!({"accepted":false,"reason":"event_not_supported"})),
            )
                .into_response();
        }
        Err(_) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({"error":"Invalid GitHub delivery."})),
            )
                .into_response();
        }
    };
    match service
        .ask(|tx| Command::GitHubLifecycle(delivery, tx))
        .await
    {
        Ok(()) => (
            StatusCode::ACCEPTED,
            Json(serde_json::json!({"accepted":true})),
        )
            .into_response(),
        Err(error) => {
            let status = match error.code {
                connectrpc::ErrorCode::Aborted => StatusCode::CONFLICT,
                connectrpc::ErrorCode::InvalidArgument => StatusCode::BAD_REQUEST,
                _ => StatusCode::SERVICE_UNAVAILABLE,
            };
            (
                status,
                Json(serde_json::json!({"error":"GitHub delivery could not be recorded."})),
            )
                .into_response()
        }
    }
}
#[cfg(test)]
#[path = "webhook_tests.rs"]
mod tests;
