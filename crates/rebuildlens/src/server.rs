use crate::{
    api::ApiError,
    catalog::{self, CaptureList, CompareCaptures},
    model::Report,
};
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State, rejection::JsonRejection},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use serde_json::Value;
use std::{io::Write, path::PathBuf, sync::Arc};
use tower_http::services::ServeDir;
#[derive(Clone)]
struct Session {
    token: String,
    host: String,
    report: Option<Arc<Report>>,
    captures: Option<Arc<PathBuf>>,
}
/// What a session starts with: an initial comparison, a capture folder to choose from, or both.
pub struct Start {
    pub report: Option<Report>,
    pub captures: Option<PathBuf>,
    pub port: u16,
    pub no_browser: bool,
}
pub async fn serve(start: Start) -> Result<()> {
    let Start {
        report,
        captures,
        port,
        no_browser,
    } = start;
    let assets = crate::assets::Assets::locate()?;
    let dist = assets.web_ui()?.to_path_buf();
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let host = listener.local_addr()?.to_string();
    let token = uuid::Uuid::new_v4().to_string();
    let state = Session {
        token: token.clone(),
        host: host.clone(),
        report: report.map(Arc::new),
        captures: captures.clone().map(Arc::new),
    };
    let api = Router::new()
        .route("/report", get(current))
        .route("/compare", post(compare))
        .route("/captures", get(captures_list))
        .route("/captures/compare", post(compare_captures))
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .route_layer(middleware::from_fn_with_state(state.clone(), authorize));
    let app = Router::new()
        .nest("/api", api)
        .fallback_service(ServeDir::new(dist))
        .layer(middleware::from_fn(headers))
        .with_state(state);
    let url = format!("http://{host}/#session={token}");
    let folder = captures.map_or(String::new(), |dir| {
        format!(
            "  Captures from {}\n",
            crate::safe(&dir.display().to_string())
        )
    });
    // Unlike println!, this does not end the session if nobody reads the message.
    let _ = writeln!(
        std::io::stdout(),
        "\n  RebuildLens · local evidence inspector\n\n  {url}\n\n{folder}  Read-only evidence. No commands run by the browser.\n  Ctrl+C closes the session.\n"
    );
    if !no_browser {
        open(&url);
    }
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .context("Local inspector stopped")?;
    Ok(())
}
fn open(url: &str) {
    #[cfg(target_os = "macos")]
    let mut c = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut c = {
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", ""]);
        c
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut c = std::process::Command::new("xdg-open");
    let _ = c
        .arg(url)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}
type Rejection = (StatusCode, Json<ApiError>);
fn rejection(status: StatusCode, message: impl ToString) -> Rejection {
    (
        status,
        Json(ApiError {
            error: message.to_string(),
        }),
    )
}
async fn current(State(s): State<Session>) -> Result<Json<Report>, Rejection> {
    s.report.map(|r| Json((*r).clone())).ok_or_else(|| {
        rejection(
            StatusCode::NOT_FOUND,
            "No comparison yet. Choose two captures to compare.",
        )
    })
}
async fn captures_list(State(s): State<Session>) -> Result<Json<CaptureList>, Rejection> {
    let Some(folder) = s.captures else {
        return Ok(Json(CaptureList::none()));
    };
    let read_folder = Arc::clone(&folder);
    tokio::task::spawn_blocking(move || catalog::list(&read_folder))
        .await
        .map_err(|e| rejection(StatusCode::INTERNAL_SERVER_ERROR, e))?
        .map(Json)
        .map_err(|e| {
            rejection(
                StatusCode::UNPROCESSABLE_ENTITY,
                catalog::display_error(&e, &folder),
            )
        })
}
/// Compares two bundles from the session folder by ID. Both are verified in full first.
async fn compare_captures(
    State(s): State<Session>,
    body: Result<Json<CompareCaptures>, JsonRejection>,
) -> Result<Json<Report>, Rejection> {
    let Json(request) = body.map_err(rejected)?;
    let folder = s.captures.ok_or_else(|| {
        rejection(
            StatusCode::NOT_FOUND,
            "This session has no capture folder. Start it with `rebuildlens open <folder>`.",
        )
    })?;
    let read_folder = Arc::clone(&folder);
    tokio::task::spawn_blocking(move || {
        let evidence = |id: &str| -> Result<crate::model::Evidence> {
            let (manifest, summary) = crate::bundle::open(&catalog::resolve(&read_folder, id)?)
                .with_context(|| format!("Capture {id} cannot be compared"))?;
            Ok(crate::model::Evidence {
                summary,
                recording: manifest.recording,
            })
        };
        crate::model::analyze_evidence(evidence(&request.before)?, evidence(&request.after)?)
    })
    .await
    .map_err(|e| rejection(StatusCode::INTERNAL_SERVER_ERROR, e))?
    .map(Json)
    .map_err(|e| {
        rejection(
            StatusCode::UNPROCESSABLE_ENTITY,
            catalog::display_error(&e, &folder),
        )
    })
}
/// Comparison bodies above this size are refused before parsing, matching the CLI file limit.
const BODY_LIMIT: usize = 8 * 1024 * 1024;
/// Maps body rejections to the API error contract instead of axum's plain-text bodies.
fn rejected(r: JsonRejection) -> Rejection {
    let status = r.status();
    let message = match status {
        StatusCode::PAYLOAD_TOO_LARGE => {
            format!("Evidence exceeds {} MiB", BODY_LIMIT / 1024 / 1024)
        }
        StatusCode::UNSUPPORTED_MEDIA_TYPE => "Send evidence as application/json".to_owned(),
        _ => format!(
            "Evidence is not valid JSON: {}",
            crate::safe(&r.body_text())
                .chars()
                .take(512)
                .collect::<String>()
        ),
    };
    rejection(status, message)
}
async fn compare(value: Result<Json<Value>, JsonRejection>) -> Result<Json<Report>, Rejection> {
    let Json(value) = value.map_err(rejected)?;
    crate::model::analyze(value).map(Json).map_err(|e| {
        rejection(
            StatusCode::UNPROCESSABLE_ENTITY,
            crate::safe(&e.to_string()),
        )
    })
}
async fn authorize(
    State(s): State<Session>,
    r: Request,
    next: Next,
) -> Result<Response, Rejection> {
    let denied = rejection;
    if r.headers().get(header::HOST).and_then(|v| v.to_str().ok()) != Some(s.host.as_str()) {
        return Err(denied(StatusCode::FORBIDDEN, "Invalid session host"));
    }
    let cross_origin = r
        .headers()
        .get(header::ORIGIN)
        .is_some_and(|origin| origin.as_bytes() != format!("http://{}", s.host).as_bytes());
    // Fetch Metadata: browsers label requests started by another site, even without Origin.
    let cross_site = r
        .headers()
        .get("sec-fetch-site")
        .is_some_and(|site| site != "same-origin" && site != "none");
    if cross_origin || cross_site {
        return Err(denied(
            StatusCode::FORBIDDEN,
            "Cross-origin request blocked",
        ));
    }
    let given = r
        .headers()
        .get(header::AUTHORIZATION)
        .map_or(&[][..], |v| v.as_bytes());
    if !same_secret(given, format!("Bearer {}", s.token).as_bytes()) {
        return Err(denied(
            StatusCode::UNAUTHORIZED,
            "Open the session link from the CLI",
        ));
    }
    Ok(next.run(r).await)
}
async fn headers(r: Request, next: Next) -> Response {
    let mut response = next.run(r).await;
    let h = response.headers_mut();
    h.insert(header::CONTENT_SECURITY_POLICY,HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"));
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(
        "cross-origin-opener-policy",
        HeaderValue::from_static("same-origin"),
    );
    h.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    response
}
/// Compares credentials without exiting at the first differing byte.
fn same_secret(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |diff, (a, b)| diff | (a ^ b))
            == 0
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn credentials_compare_whole_values() {
        assert!(same_secret(b"Bearer abc", b"Bearer abc"));
        assert!(!same_secret(b"Bearer abd", b"Bearer abc"));
        assert!(!same_secret(b"Bearer ab", b"Bearer abc"));
        assert!(!same_secret(b"", b"Bearer abc"));
    }
}
