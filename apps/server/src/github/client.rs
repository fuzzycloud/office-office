//! Server-only GitHub App transport. Credentials never enter the workspace projection.
use jsonwebtoken::{Algorithm, EncodingKey, Header};
use reqwest::{
    Client, Method,
    header::{AUTHORIZATION, HeaderValue},
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs::File, io::Read, path::Path, time::Duration};

const API: &str = "https://api.github.com";
const BODY_LIMIT: usize = 4 * 1024 * 1024;
const MAX_PAGE: u32 = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProviderErrorReason {
    Configuration,
    Transport,
    Http,
    InvalidResponse,
    Unavailable,
    Permission,
    Limit,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ProviderError {
    pub reason: ProviderErrorReason,
    pub status: Option<u16>,
}
impl ProviderError {
    fn new(reason: ProviderErrorReason) -> Self {
        Self {
            reason,
            status: None,
        }
    }
}
impl std::fmt::Display for ProviderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "GitHub provider {:?}", self.reason)
    }
}
impl std::error::Error for ProviderError {}
fn invalid() -> ProviderError {
    ProviderError::new(ProviderErrorReason::InvalidResponse)
}
fn config_error() -> ProviderError {
    ProviderError::new(ProviderErrorReason::Configuration)
}

pub struct GitHubAppConfig {
    pub app_id: u64,
    pub client_id: String,
    pub slug: String,
    pub private_key_pem: Vec<u8>,
    pub webhook_secret: Vec<u8>,
}
pub struct GitHubApp {
    app_id: u64,
    client_id: String,
    slug: String,
    signing_key: EncodingKey,
    webhook_secret: Vec<u8>,
    http: Client,
    base: String,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Installation {
    pub id: u64,
    pub app_id: u64,
    pub account_id: u64,
    pub account_login: String,
    pub account_type: String,
    pub repository_selection: String,
    pub issues_permission: String,
    pub suspended: bool,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Repository {
    pub id: u64,
    pub full_name: String,
    pub visibility: String,
    pub html_url: String,
    pub has_issues: bool,
    pub archived: bool,
    pub disabled: bool,
}
#[derive(Deserialize)]
struct RawAccount {
    id: u64,
    login: String,
    #[serde(rename = "type")]
    kind: String,
}
#[derive(Deserialize)]
struct RawInstallation {
    id: u64,
    app_id: u64,
    account: RawAccount,
    repository_selection: String,
    permissions: BTreeMap<String, String>,
    suspended_at: Value,
}
#[derive(Deserialize)]
struct RawRepository {
    id: u64,
    full_name: String,
    visibility: String,
    has_issues: bool,
    archived: bool,
    disabled: bool,
}
#[derive(Deserialize)]
struct RawToken {
    token: String,
    expires_at: String,
    permissions: BTreeMap<String, String>,
    repositories: Option<Vec<RawRepository>>,
}
#[derive(Serialize)]
struct Claims<'a> {
    iat: i64,
    exp: i64,
    iss: &'a str,
}

impl GitHubApp {
    pub fn from_env() -> Result<Option<Self>, ProviderError> {
        let test_api = std::env::var_os("OFFICE_GITHUB_TEST_API_URL");
        if test_api.is_some() && !cfg!(feature = "github-test-api") {
            return Err(config_error());
        }
        let names = [
            "OFFICE_GITHUB_APP_ID",
            "OFFICE_GITHUB_APP_SLUG",
            "OFFICE_GITHUB_PRIVATE_KEY_FILE",
            "OFFICE_GITHUB_WEBHOOK_SECRET_FILE",
        ];
        let values: Vec<_> = names.iter().map(std::env::var_os).collect();
        let client_id = std::env::var_os("OFFICE_GITHUB_CLIENT_ID");
        if values.iter().all(Option::is_none) && client_id.is_none() && test_api.is_none() {
            return Ok(None);
        }
        let values: Vec<String> = values
            .into_iter()
            .map(|v| {
                v.and_then(|s| s.into_string().ok())
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(config_error)
            })
            .collect::<Result<_, _>>()?;
        let app_id = values[0].parse::<u64>().map_err(|_| config_error())?;
        let client_id = match client_id {
            Some(v) => v.into_string().map_err(|_| config_error())?,
            None => app_id.to_string(),
        };
        let app = Self::new(GitHubAppConfig {
            app_id,
            client_id,
            slug: values[1].clone(),
            private_key_pem: read_private(Path::new(&values[2]), 65536)?,
            webhook_secret: read_private(Path::new(&values[3]), 4096)?,
        })?;
        #[cfg(feature = "github-test-api")]
        let app = match test_api {
            Some(base) => app.with_test_base(&base.into_string().map_err(|_| config_error())?)?,
            None => app,
        };
        Ok(Some(app))
    }
    pub fn new(config: GitHubAppConfig) -> Result<Self, ProviderError> {
        if config.app_id == 0
            || config.client_id.trim().is_empty()
            || config.client_id.len() > 255
            || !valid_slug(&config.slug)
            || config.private_key_pem.len() > 65536
            || config.webhook_secret.len() > 4096
            || config.webhook_secret.iter().all(u8::is_ascii_whitespace)
        {
            return Err(config_error());
        }
        let signing_key =
            EncodingKey::from_rsa_pem(&config.private_key_pem).map_err(|_| config_error())?;
        let http = Client::builder()
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("office-office-github-app")
            .build()
            .map_err(|_| config_error())?;
        let app = Self {
            app_id: config.app_id,
            client_id: config.client_id,
            slug: config.slug,
            signing_key,
            webhook_secret: config.webhook_secret,
            http,
            base: API.to_owned(),
        };
        app.jwt()?;
        Ok(app)
    }
    pub fn is_sample_provider(&self) -> bool {
        self.base != API
    }
    pub fn app_id(&self) -> u64 {
        self.app_id
    }
    pub fn slug(&self) -> &str {
        &self.slug
    }
    pub fn installation_url(&self) -> String {
        format!("https://github.com/apps/{}/installations/new", self.slug)
    }
    pub(super) fn webhook_secret(&self) -> &[u8] {
        &self.webhook_secret
    }
    fn jwt(&self) -> Result<String, ProviderError> {
        let now = chrono::Utc::now().timestamp();
        jsonwebtoken::encode(
            &Header::new(Algorithm::RS256),
            &Claims {
                iat: now - 60,
                exp: now + 540,
                iss: &self.client_id,
            },
            &self.signing_key,
        )
        .map_err(|_| config_error())
    }
    async fn request<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        token: &str,
        body: Option<Value>,
    ) -> Result<T, ProviderError> {
        let mut auth = HeaderValue::from_str(&format!("Bearer {token}")).map_err(|_| invalid())?;
        auth.set_sensitive(true);
        let mut request = self
            .http
            .request(method, format!("{}{path}", self.base))
            .header(AUTHORIZATION, auth)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2026-03-10");
        if let Some(body) = body {
            request = request.json(&body)
        }
        let mut response = request
            .send()
            .await
            .map_err(|_| ProviderError::new(ProviderErrorReason::Transport))?;
        if !response.status().is_success() {
            return Err(ProviderError {
                reason: ProviderErrorReason::Http,
                status: Some(response.status().as_u16()),
            });
        }
        if response
            .content_length()
            .is_some_and(|length| length > BODY_LIMIT as u64)
        {
            return Err(ProviderError::new(ProviderErrorReason::Limit));
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| ProviderError::new(ProviderErrorReason::Transport))?
        {
            if chunk.len() > BODY_LIMIT - bytes.len() {
                return Err(ProviderError::new(ProviderErrorReason::Limit));
            }
            bytes.extend_from_slice(&chunk);
        }
        serde_json::from_slice(&bytes).map_err(|_| invalid())
    }
    fn installation_value(&self, raw: RawInstallation) -> Result<Installation, ProviderError> {
        if raw.id == 0
            || raw.app_id != self.app_id
            || raw.account.id == 0
            || !valid_slug(&raw.account.login)
            || !matches!(
                raw.account.kind.as_str(),
                "User" | "Organization" | "Enterprise"
            )
            || !matches!(raw.repository_selection.as_str(), "all" | "selected")
        {
            return Err(invalid());
        }
        let suspended = match raw.suspended_at {
            Value::Null => false,
            Value::String(s) if chrono::DateTime::parse_from_rfc3339(&s).is_ok() => true,
            _ => return Err(invalid()),
        };
        let issues_permission = raw.permissions.get("issues").cloned().unwrap_or_default();
        if !matches!(issues_permission.as_str(), "" | "read" | "write") {
            return Err(invalid());
        }
        Ok(Installation {
            id: raw.id,
            app_id: raw.app_id,
            account_id: raw.account.id,
            account_login: raw.account.login,
            account_type: raw.account.kind,
            repository_selection: raw.repository_selection,
            issues_permission,
            suspended,
        })
    }
    pub async fn installation(&self, id: u64) -> Result<Installation, ProviderError> {
        if id == 0 {
            return Err(invalid());
        }
        let raw = self
            .request(
                Method::GET,
                &format!("/app/installations/{id}"),
                &self.jwt()?,
                None,
            )
            .await?;
        let installation = self.installation_value(raw)?;
        if installation.id != id {
            return Err(invalid());
        }
        Ok(installation)
    }
    pub async fn list_installations(
        &self,
        page: u32,
    ) -> Result<(Vec<Installation>, Option<u32>), ProviderError> {
        check_page(page)?;
        let values: Vec<RawInstallation> = self
            .request(
                Method::GET,
                &format!("/app/installations?per_page=100&page={page}"),
                &self.jwt()?,
                None,
            )
            .await?;
        let next = next_page(page, values.len())?;
        Ok((
            values
                .into_iter()
                .map(|v| self.installation_value(v))
                .collect::<Result<_, _>>()?,
            next,
        ))
    }
    async fn token(
        &self,
        id: u64,
        repository: Option<u64>,
        issues: Option<&str>,
    ) -> Result<String, ProviderError> {
        let mut permissions = json!({"metadata":"read"});
        if let Some(issues) = issues {
            permissions["issues"] = json!(issues)
        }
        let mut body = json!({"permissions":permissions});
        if let Some(id) = repository {
            body["repository_ids"] = json!([id])
        }
        let raw: RawToken = self
            .request(
                Method::POST,
                &format!("/app/installations/{id}/access_tokens"),
                &self.jwt()?,
                Some(body),
            )
            .await?;
        let expiry = chrono::DateTime::parse_from_rfc3339(&raw.expires_at)
            .map_err(|_| invalid())?
            .timestamp();
        let now = chrono::Utc::now().timestamp();
        if raw.token.is_empty()
            || raw.token.len() > 4096
            || raw
                .token
                .bytes()
                .any(|b| b.is_ascii_whitespace() || b.is_ascii_control())
            || expiry <= now
            || expiry > now + 3660
        {
            return Err(invalid());
        }
        if raw.permissions.get("metadata").map(String::as_str) != Some("read")
            || raw
                .permissions
                .iter()
                .any(|(name, value)| match name.as_str() {
                    "metadata" => value != "read",
                    "issues" => Some(value.as_str()) != issues,
                    _ => true,
                })
            || issues.is_some_and(|level| {
                raw.permissions.get("issues").map(String::as_str) != Some(level)
            })
        {
            return Err(ProviderError::new(ProviderErrorReason::Permission));
        }
        if let (Some(id), Some(repositories)) = (repository, raw.repositories)
            && (repositories.len() != 1 || repositories[0].id != id)
        {
            return Err(invalid());
        }
        Ok(raw.token)
    }
    pub async fn list_repositories(
        &self,
        id: u64,
        page: u32,
    ) -> Result<(Vec<Repository>, Option<u32>), ProviderError> {
        check_page(page)?;
        let installation = self.installation(id).await?;
        if installation.suspended {
            return Err(ProviderError::new(ProviderErrorReason::Unavailable));
        }
        let token = self.token(id, None, None).await?;
        #[derive(Deserialize)]
        struct Page {
            total_count: u64,
            repositories: Vec<RawRepository>,
        }
        let values: Page = self
            .request(
                Method::GET,
                &format!("/installation/repositories?per_page=100&page={page}"),
                &token,
                None,
            )
            .await?;
        let next = next_page(page, values.repositories.len())?;
        if values.total_count > 100000 {
            return Err(ProviderError::new(ProviderErrorReason::Limit));
        }
        Ok((
            values
                .repositories
                .into_iter()
                .map(repository_value)
                .collect::<Result<_, _>>()?,
            next,
        ))
    }
    pub async fn resolve_repository(
        &self,
        id: u64,
        repo_id: u64,
        require_write: bool,
    ) -> Result<(Installation, Repository), ProviderError> {
        if repo_id == 0 {
            return Err(invalid());
        }
        let installation = self.installation(id).await?;
        if installation.suspended {
            return Err(ProviderError::new(ProviderErrorReason::Unavailable));
        }
        if !matches!(installation.issues_permission.as_str(), "read" | "write")
            || (require_write && installation.issues_permission != "write")
        {
            return Err(ProviderError::new(ProviderErrorReason::Permission));
        }
        let token = self
            .token(
                id,
                Some(repo_id),
                Some(if require_write { "write" } else { "read" }),
            )
            .await?;
        let repo = repository_value(
            self.request(
                Method::GET,
                &format!("/repositories/{repo_id}"),
                &token,
                None,
            )
            .await?,
        )?;
        if repo.id != repo_id {
            return Err(invalid());
        }
        if !repo.has_issues || repo.archived || repo.disabled {
            return Err(ProviderError::new(ProviderErrorReason::Unavailable));
        }
        Ok((installation, repo))
    }
    #[cfg(test)]
    pub(crate) fn test_app(
        app_id: u64,
        client_id: &str,
        slug: &str,
        key: &str,
        base: &str,
    ) -> Result<Self, ProviderError> {
        let app = Self::new(GitHubAppConfig {
            app_id,
            client_id: client_id.into(),
            slug: slug.into(),
            private_key_pem: key.as_bytes().to_vec(),
            webhook_secret: b"synthetic-test-secret".to_vec(),
        })?;
        app.with_test_base(base)
    }
    #[cfg(any(test, feature = "github-test-api"))]
    fn with_test_base(mut self, base: &str) -> Result<Self, ProviderError> {
        let url = url::Url::parse(base).map_err(|_| config_error())?;
        if url.scheme() != "http"
            || url.host_str() != Some("127.0.0.1")
            || url.port().is_none()
            || url.path() != "/"
            || url.query().is_some()
            || url.fragment().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(config_error());
        }
        self.base = base.trim_end_matches('/').into();
        Ok(self)
    }
}
fn valid_slug(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 100
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
fn repository_value(raw: RawRepository) -> Result<Repository, ProviderError> {
    let parts: Vec<_> = raw.full_name.split('/').collect();
    if raw.id == 0
        || parts.len() != 2
        || !valid_slug(parts[0])
        || parts[1].is_empty()
        || parts[1].len() > 100
        || matches!(parts[1], "." | "..")
        || !parts[1]
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        || !matches!(raw.visibility.as_str(), "public" | "private" | "internal")
    {
        return Err(invalid());
    }
    Ok(Repository {
        id: raw.id,
        html_url: format!("https://github.com/{}", raw.full_name),
        full_name: raw.full_name,
        visibility: raw.visibility,
        has_issues: raw.has_issues,
        archived: raw.archived,
        disabled: raw.disabled,
    })
}
fn check_page(page: u32) -> Result<(), ProviderError> {
    if !(1..=MAX_PAGE).contains(&page) {
        Err(ProviderError::new(ProviderErrorReason::Limit))
    } else {
        Ok(())
    }
}
fn next_page(page: u32, count: usize) -> Result<Option<u32>, ProviderError> {
    if count > 100 || (count == 100 && page == MAX_PAGE) {
        Err(ProviderError::new(ProviderErrorReason::Limit))
    } else {
        Ok((count == 100).then_some(page + 1))
    }
}
fn read_private(path: &Path, limit: usize) -> Result<Vec<u8>, ProviderError> {
    let before = std::fs::symlink_metadata(path).map_err(|_| config_error())?;
    if !before.is_file() {
        return Err(config_error());
    }
    let file = File::open(path).map_err(|_| config_error())?;
    let metadata = file.metadata().map_err(|_| config_error())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if metadata.mode() & 0o077 != 0
            || before.dev() != metadata.dev()
            || before.ino() != metadata.ino()
        {
            return Err(config_error());
        }
    }
    #[cfg(not(unix))]
    {
        return Err(config_error());
    }
    if metadata.len() > limit as u64 {
        return Err(config_error());
    }
    let mut data = Vec::new();
    file.take(limit as u64 + 1)
        .read_to_end(&mut data)
        .map_err(|_| config_error())?;
    if data.len() > limit || data.iter().all(u8::is_ascii_whitespace) {
        return Err(config_error());
    }
    Ok(data)
}

#[cfg(test)]
#[path = "client_tests.rs"]
pub(crate) mod tests;
