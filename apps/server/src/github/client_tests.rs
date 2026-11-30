use super::*;
use serde_json::{Value, json};
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::{Arc, Mutex},
};

// Synthetic RSA key generated for local tests; never registered with any provider.
const TEST_KEY: &str = r#"-----BEGIN PRIVATE KEY-----
MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQCdfQXaPYA4hXCc
sXZ1it42kOt0MMH30V2Qzh/NjUbCK76rMXKElLfc4GPlzs6Wfvl/33Qnws+1rzr0
+jiufdKTN5IC2Zt4YNvxPuclR919e+MqeZMSsW4X3vHcyP55paJ4xOHiGNzbE20Y
SKHsAAdaD2c2QT3jiM3ldZp3ZCaFfNXobzKfVZ/jOCuF4UwbRfMoiOIADXgijHDt
5FIrMt+DUwogv/6PTyKVhBnOEqwISepWKSnRaovvARtwzOA6QMTgx3SQ9KHgKx4d
mRGkUTPby1Ip+TVh9c7CCelMj5yQWMN4kZ2XEek7RMMQ+lAyj+otM5TJVYVPjvV9
fAzYlqwjAgMBAAECggEAQA906/sMRvFwhyxghRuBnCyCufaDT+yn5JkTsqb+20iz
/CrW7DsaNwxHVlkzC2CG2I7qTqodl0e58aA+oiuoFh4KlIIzjVnI3W660x1SaRKV
qtddDcOChs83DpnreUv4tKtRPojifXJ/c9tHkhnI48dUMmuDYyRorCeUN3BTgwRK
bPQzNElUR3hWuWcvh/1Ay+mqokxCVnjob8eMuhOhuPC5k97TygTgmffmuhar0WVE
EwVrA2nux93F0YQoRq8RvjTXO5UQukNR6YpjVKosfQOx972USDR6vguLcUOLhVuy
r7U0K0P0YrEduxYlHQigAopMN8r76GnoabSBX8OyoQKBgQDcD9ZPKq+N9JA9Abxg
GsYcGyaYzZ+nHQc60Rg/W4aFMRwMFmPcnXgj5g1Jr0hGdAzzhXxtzlBLTj6sdfm3
4m0PRKGerXpV6QjHmW7skmr9Kl+xi6YXtxwc82ofxmzQDbrWbQ5nUwlVwh8VXqNi
zD67gW1Hw40HM4a9IbAfJvDrCQKBgQC3NSpRD55mvUVTMqJAuoYEVFPMllTNybM9
cVLvUlldVL7o8kCOQn/oZeY9rDstPxsNDZ77f/3dH1LFfdSyMojloexbSoQvWsGm
7K6fAA+5+brrqaQ5P+cXZzIf3hJjoq37YOeQ1n/F+ryKGwPIFv9zIUtuZvSJEBZs
wcXeP+DsywKBgGxSz2eA15HFBQtCw3t7MnG7W7Bz51bXjyuAqbLmVr1Rg0Df9KAw
U2c4YuoWgjlL/uQQnUNf/15SUb+LAzVlG9IcMoJtWn7Xix7VhCinmkqshRZca5HY
7NnDaEXj4sQ3PfU3EZQC5+FzAOIAB+UmLOsXtrdQpycYUgbfglaTUJwhAoGAGhZj
9C75K0AAQxyOphDpTGyFkjhF0xfJghJE8PcU6olKtfjo4FjvxbPc2SNROdwmifFK
lh1flMEFFEIaq1Uu0SQBd+5gbC3MLWy+YL2tf5nj1/LMA6rpyRdUt9zzWWSsyYK+
9ozUnOhbOH8oRrGfplEzYIEgiPPVfZ8KAd+us4kCgYAPf/mW02R5w1kmkW+kvxda
K8puAgLjLUDafpAtF/WlDHTZ2B8i2s148nyi5iikhDDPtvXNKR4MFLPJa0haG/4h
fzd+fNBom/s791C+xJSLmeFYxMJ5ff6fI3SNaKFc5wOuM/Oih8w/3RDqxiiwWCL1
8gxRbAx1XwtL6hmYXfipkg==
-----END PRIVATE KEY-----
"#;

const TEST_PUBLIC_KEY: &str = r#"-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAnX0F2j2AOIVwnLF2dYre
NpDrdDDB99FdkM4fzY1Gwiu+qzFyhJS33OBj5c7Oln75f990J8LPta869Po4rn3S
kzeSAtmbeGDb8T7nJUfdfXvjKnmTErFuF97x3Mj+eaWieMTh4hjc2xNtGEih7AAH
Wg9nNkE944jN5XWad2QmhXzV6G8yn1Wf4zgrheFMG0XzKIjiAA14Ioxw7eRSKzLf
g1MKIL/+j08ilYQZzhKsCEnqVikp0WqL7wEbcMzgOkDE4Md0kPSh4CseHZkRpFEz
28tSKfk1YfXOwgnpTI+ckFjDeJGdlxHpO0TDEPpQMo/qLTOUyVWFT471fXwM2Jas
IwIDAQAB
-----END PUBLIC KEY-----
"#;

pub(crate) fn installation() -> Value {
    json!({"id":7,"app_id":42,"account":{"id":9,"login":"sample-org","type":"Organization"},"repository_selection":"selected","permissions":{"issues":"write","metadata":"read"},"suspended_at":null})
}
pub(crate) fn repository() -> Value {
    json!({"id":11,"full_name":"sample-org/project","html_url":"https://evil.test/leak","visibility":"private","has_issues":true,"archived":false,"disabled":false})
}
pub(crate) fn token() -> Value {
    json!({"token":"secret-installation-token","expires_at":(chrono::Utc::now()+chrono::Duration::minutes(59)).to_rfc3339(),"permissions":{"metadata":"read","issues":"write"},"repositories":[repository()]})
}

// A real HTTP listener exercises headers, body parsing and redirect handling.
pub(crate) fn mock(responses: Vec<(u16, Value)>) -> (GitHubApp, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let requests = Arc::new(Mutex::new(Vec::new()));
    let capture = requests.clone();
    std::thread::spawn(move || {
        for (status, body) in responses {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(std::time::Duration::from_secs(3)))
                .unwrap();
            let mut bytes = Vec::new();
            let mut buf = [0; 4096];
            loop {
                let n = stream.read(&mut buf).unwrap();
                if n == 0 {
                    break;
                }
                bytes.extend_from_slice(&buf[..n]);
                if let Some(end) = bytes.windows(4).position(|x| x == b"\r\n\r\n") {
                    let header = String::from_utf8_lossy(&bytes[..end]);
                    let length = header
                        .lines()
                        .find_map(|line| {
                            line.to_ascii_lowercase()
                                .strip_prefix("content-length: ")
                                .and_then(|s| s.parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if bytes.len() >= end + 4 + length {
                        break;
                    }
                }
            }
            capture
                .lock()
                .unwrap()
                .push(String::from_utf8(bytes).unwrap());
            let body = body.to_string();
            write!(stream,"HTTP/1.1 {status} Response\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
        }
    });
    (
        GitHubApp::test_app(42, "Iv1.client", "sample-app", TEST_KEY, &base).unwrap(),
        requests,
    )
}

#[test]
fn jwt_uses_rs256_client_id_and_bounded_claims() {
    let (app, _) = mock(vec![]);
    let jwt = app.jwt().unwrap();
    let key = jsonwebtoken::DecodingKey::from_rsa_pem(TEST_PUBLIC_KEY.as_bytes()).unwrap();
    let decoded = jsonwebtoken::decode::<Value>(
        &jwt,
        &key,
        &jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::RS256),
    )
    .unwrap();
    assert_eq!(decoded.header.alg, jsonwebtoken::Algorithm::RS256);
    assert_eq!(decoded.claims["iss"], "Iv1.client");
    let now = chrono::Utc::now().timestamp();
    assert!((now - 62..=now - 58).contains(&decoded.claims["iat"].as_i64().unwrap()));
    assert!((now + 538..=now + 542).contains(&decoded.claims["exp"].as_i64().unwrap()));
}

#[tokio::test]
async fn resolve_scopes_exact_repository_and_permission_and_canonicalizes_url() {
    let (app, requests) = mock(vec![
        (200, installation()),
        (201, token()),
        (200, repository()),
    ]);
    let (installation, repo) = app.resolve_repository(7, 11, true).await.unwrap();
    assert_eq!(installation.account_id, 9);
    assert_eq!(repo.html_url, "https://github.com/sample-org/project");
    let requests = requests.lock().unwrap();
    assert_eq!(requests.len(), 3);
    assert!(requests[0].starts_with("GET /app/installations/7 "));
    let payload: Value =
        serde_json::from_str(requests[1].split("\r\n\r\n").nth(1).unwrap()).unwrap();
    assert_eq!(
        payload,
        json!({"repository_ids":[11],"permissions":{"metadata":"read","issues":"write"}})
    );
    assert!(requests[2].starts_with("GET /repositories/11 "));
    assert!(requests[2].contains("Bearer secret-installation-token"));
    assert!(requests[2].contains("2026-03-10"));
}

#[tokio::test]
async fn discovery_token_requests_metadata_only() {
    let mut discovery_token = token();
    discovery_token["permissions"] = json!({"metadata":"read"});
    let (app, requests) = mock(vec![
        (200, installation()),
        (201, discovery_token),
        (200, json!({"total_count":1,"repositories":[repository()]})),
    ]);
    let (repos, next) = app.list_repositories(7, 1).await.unwrap();
    assert_eq!(repos.len(), 1);
    assert_eq!(next, None);
    let requests = requests.lock().unwrap();
    let payload: Value =
        serde_json::from_str(requests[1].split("\r\n\r\n").nth(1).unwrap()).unwrap();
    assert_eq!(payload, json!({"permissions":{"metadata":"read"}}));
}

#[tokio::test]
async fn installation_mismatch_suspension_and_permission_fail_before_token() {
    for bad in [
        json!({"app_id":99}),
        json!({"suspended_at":"2026-01-01T00:00:00Z"}),
        json!({"permissions":{"issues":"read"}}),
    ] {
        let mut value = installation();
        for (key, value2) in bad.as_object().unwrap() {
            value[key] = value2.clone();
        }
        let (app, requests) = mock(vec![(200, value)]);
        assert!(app.resolve_repository(7, 11, true).await.is_err());
        assert_eq!(requests.lock().unwrap().len(), 1);
    }
}

#[tokio::test]
async fn rejects_expired_token_wrong_repository_and_provider_secrets() {
    let mut expired = token();
    expired["expires_at"] = json!("2000-01-01T00:00:00Z");
    let (app, _) = mock(vec![(200, installation()), (201, expired)]);
    assert!(app.resolve_repository(7, 11, false).await.is_err());
    let mut read_token = token();
    read_token["permissions"]["issues"] = json!("read");
    let mut wrong = repository();
    wrong["id"] = json!(12);
    let (app, _) = mock(vec![(200, installation()), (201, read_token), (200, wrong)]);
    assert!(app.resolve_repository(7, 11, false).await.is_err());
    let (app, _) = mock(vec![(
        401,
        json!({"message":"secret-installation-token PRIVATE KEY provider body"}),
    )]);
    let error = app.list_installations(1).await.unwrap_err();
    assert_eq!(error.status, Some(401));
    assert!(!format!("{error} {error:?}").contains("secret-installation-token"));
}

#[tokio::test]
async fn pagination_is_bounded_and_uses_fixed_paths() {
    let entries = vec![installation(); 100];
    let (app, requests) = mock(vec![(200, json!(entries))]);
    let (entries, next) = app.list_installations(1).await.unwrap();
    assert_eq!(entries.len(), 100);
    assert_eq!(next, Some(2));
    assert!(requests.lock().unwrap()[0].starts_with("GET /app/installations?per_page=100&page=1 "));
    assert!(app.list_installations(0).await.is_err());
}

#[tokio::test]
async fn redirect_never_forwards_authentication() {
    let trap = TcpListener::bind("127.0.0.1:0").unwrap();
    trap.set_nonblocking(true).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let location = format!("http://{}/secret", trap.local_addr().unwrap());
    std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buf = [0; 8192];
        let _ = stream.read(&mut buf).unwrap();
        write!(stream,"HTTP/1.1 302 Found\r\nLocation: {location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
    });
    let app = GitHubApp::test_app(42, "Iv1.client", "sample-app", TEST_KEY, &base).unwrap();
    let error = app.list_installations(1).await.unwrap_err();
    assert_eq!(error.status, Some(302));
    assert_eq!(
        trap.accept().unwrap_err().kind(),
        std::io::ErrorKind::WouldBlock
    );
}

#[tokio::test]
async fn bounded_body_rejects_chunked_overflow_and_malformed_json() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buf = [0; 8192];
        let _ = stream.read(&mut buf).unwrap();
        write!(
            stream,
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n"
        )
        .unwrap();
        let chunk = "x".repeat(65536);
        for _ in 0..65 {
            if write!(stream, "{:x}\r\n{chunk}\r\n", chunk.len()).is_err() {
                return;
            }
        }
        let _ = write!(stream, "0\r\n\r\n");
    });
    let app = GitHubApp::test_app(42, "Iv1.client", "sample-app", TEST_KEY, &base).unwrap();
    assert_eq!(
        app.list_installations(1).await.unwrap_err().reason,
        ProviderErrorReason::Limit
    );
    let (app, _) = mock(vec![(200, json!({"unexpected":"secret-token"}))]);
    let error = app.list_installations(1).await.unwrap_err();
    assert_eq!(error.reason, ProviderErrorReason::InvalidResponse);
    assert!(!format!("{error:?}").contains("secret-token"));
}

#[tokio::test]
async fn rejects_excess_permissions_invalid_expiry_and_unavailable_repository() {
    let mut excess = token();
    excess["permissions"]["contents"] = json!("read");
    let mut far_expiry = token();
    far_expiry["expires_at"] =
        json!((chrono::Utc::now() + chrono::Duration::hours(2)).to_rfc3339());
    let mut empty = token();
    empty["token"] = json!("");
    for response in [excess, far_expiry, empty] {
        let (app, _) = mock(vec![(200, installation()), (201, response)]);
        assert!(app.resolve_repository(7, 11, true).await.is_err());
    }
    for field in ["archived", "disabled", "has_issues"] {
        let mut repo = repository();
        repo[field] = json!(field != "has_issues");
        let (app, _) = mock(vec![(200, installation()), (201, token()), (200, repo)]);
        assert_eq!(
            app.resolve_repository(7, 11, true)
                .await
                .unwrap_err()
                .reason,
            ProviderErrorReason::Unavailable
        );
    }
}

#[test]
#[cfg(unix)]
fn private_files_are_bounded_regular_and_owner_only() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("secret");
    std::fs::write(&path, b"synthetic-secret").unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    assert_eq!(read_private(&path, 4096).unwrap(), b"synthetic-secret");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o640)).unwrap();
    assert!(read_private(&path, 4096).is_err());
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    assert!(read_private(&path, 4).is_err());
    let link = dir.path().join("link");
    symlink(&path, &link).unwrap();
    assert!(read_private(&link, 4096).is_err());
    std::fs::write(&path, b" \n").unwrap();
    assert!(read_private(&path, 4096).is_err());
    assert!(read_private(dir.path(), 4096).is_err());
}
