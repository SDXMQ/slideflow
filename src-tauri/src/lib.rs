//! SlideFlow Tauri 셸. 창·메뉴·파일 다이얼로그·IPC를 담당하고,
//! 문서 모델과 편집 로직은 `slideflow-core`에 위임한다 (DESIGN.md §2).

mod commands;
mod export_commands;
mod file_commands;
mod fonts;
mod recent;
mod session;
mod window_commands;

use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use slideflow_core::{AssetStore, Editor, MemoryAssets, sample};
use tauri::http::{self, StatusCode, header};
use tauri::{Emitter, Manager};

/// 앱 전체에서 공유하는 편집 상태. 영속 상태의 단일 원본 (DESIGN.md §3).
pub struct AppState {
    pub editor: Mutex<Editor>,
    pub assets: Mutex<MemoryAssets>,
    /// 현재 문서의 파일 경로 등 (file_commands)
    pub file: Mutex<FileState>,
    /// 프런트에서 아직 커밋하지 않은 텍스트·노트 편집이 있는지 (session::set_editing).
    /// 문서가 깨끗해도 닫기 전에 프런트가 커밋할 기회를 준다.
    pub editing: AtomicBool,
    /// 문서 교체 세대 번호 (`sf-asset` URL 캐시 무효화용)
    pub doc_gen: AtomicU64,
}

#[derive(Default)]
pub struct FileState {
    pub path: Option<PathBuf>,
    pub from_html: bool,
    /// 시작 인자로 받은 파일 (파일 연결). 프런트가 한 번 가져간다.
    pub startup: Option<PathBuf>,
    /// Rust 측 저장 대화상자로 확정된 내보내기 경로 (PDF·그림 내보내기 1회용)
    pub pending_export: Option<PathBuf>,
}

impl AppState {
    fn new() -> Self {
        Self {
            // 첫 실행 시 데모 덱을 연다. 파일 열기는 M1b에서 추가.
            editor: Mutex::new(Editor::new({
                let mut doc = sample::demo();
                doc.ensure_master();
                doc
            })),
            assets: Mutex::new(MemoryAssets::default()),
            file: Mutex::new(FileState {
                startup: session::startup_arg(),
                ..FileState::default()
            }),
            editing: AtomicBool::new(false),
            doc_gen: AtomicU64::new(1),
        }
    }
}

fn asset_error_response(status: StatusCode, msg: &'static [u8]) -> http::Response<Vec<u8>> {
    http::Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(msg.to_vec())
        .unwrap()
}

/// `Range: bytes=start-end` 헤더를 `[start, end]` (inclusive) 로 해석한다.
fn parse_byte_range(hdr: &str, total: usize) -> Option<(usize, usize)> {
    if total == 0 {
        return None;
    }
    let spec = hdr.trim().strip_prefix("bytes=")?;
    // 다중 범위는 단일 응답으로 폴백한다
    if spec.contains(',') {
        return None;
    }
    let (a, b) = spec.split_once('-')?;
    let a = a.trim();
    let b = b.trim();
    if a.is_empty() {
        let suffix: usize = b.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        return Some((start, total - 1));
    }
    let start: usize = a.parse().ok()?;
    if start >= total {
        return None;
    }
    let end = if b.is_empty() {
        total - 1
    } else {
        b.parse::<usize>().ok()?.min(total - 1)
    };
    (start <= end).then_some((start, end))
}

fn serve_asset(app: &tauri::AppHandle, request: http::Request<Vec<u8>>) -> http::Response<Vec<u8>> {
    let asset_id = request.uri().path().rsplit('/').next().unwrap_or("");
    if asset_id.is_empty() || !asset_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return asset_error_response(StatusCode::NOT_FOUND, b"asset not found");
    }
    let state = app.state::<AppState>();
    let lookup = state
        .editor
        .lock()
        .ok()
        .and_then(|ed| ed.doc().asset(asset_id).map(|a| (a.path.clone(), a.mime.clone())));
    let Some((path, mime)) = lookup else {
        return asset_error_response(StatusCode::NOT_FOUND, b"asset not found");
    };
    let bytes = state.assets.lock().ok().and_then(|assets| assets.get(&path).map(|b| b.to_vec()));
    let Some(bytes) = bytes else {
        return asset_error_response(StatusCode::NOT_FOUND, b"asset bytes not found");
    };

    let total = bytes.len();
    if let Some(range_hdr) = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok())
        && let Some((start, end)) = parse_byte_range(range_hdr, total)
    {
        let slice = bytes[start..=end].to_vec();
        return http::Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, &mime)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"))
            .header(header::CONTENT_LENGTH, slice.len())
            .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
            .body(slice)
            .unwrap();
    }

    http::Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, &mime)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total)
        .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
        .body(bytes)
        .unwrap()
}

/// 코드 블록 요소의 iframe 문서 (`sf-code://localhost/<요소 id>`).
/// 편집기 창의 CSP는 인라인 스크립트를 막으므로 사용자 코드는 별도 출처의 이 문서로 띄운다.
/// iframe은 `sandbox="allow-scripts"`(same-origin 없음)라 덱·IPC에 닿지 못한다.
fn serve_code(app: &tauri::AppHandle, request: http::Request<Vec<u8>>) -> http::Response<Vec<u8>> {
    let el_id = request.uri().path().rsplit('/').next().unwrap_or("");
    if el_id.is_empty() || !el_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return asset_error_response(StatusCode::NOT_FOUND, b"code block not found");
    }
    let state = app.state::<AppState>();
    let doc = state
        .editor
        .lock()
        .ok()
        .and_then(|ed| match ed.doc().element(el_id).map(|el| &el.content) {
            Some(slideflow_core::model::Content::Code(c)) => Some(slideflow_core::export::code::code_document(c)),
            _ => None,
        });
    let Some(doc) = doc else {
        return asset_error_response(StatusCode::NOT_FOUND, b"code block not found");
    };
    http::Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        // 사용자 코드는 내보낸 HTML에서처럼 자유롭게 돌게 둔다 (격리는 iframe sandbox가 맡는다)
        .header(
            "Content-Security-Policy",
            "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; script-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
        )
        .header(header::CACHE_CONTROL, "no-store")
        .body(doc.into_bytes())
        .unwrap()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .register_uri_scheme_protocol("sf-asset", |ctx, request| serve_asset(ctx.app_handle(), request))
        .register_uri_scheme_protocol("sf-code", |ctx, request| serve_code(ctx.app_handle(), request))
        // 저장하지 않은 변경이 있으면 닫기를 막고 프런트에 묻게 한다 (저장/버리기/취소 뒤 quit_app)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // 두 번째 모니터 쇼 창 같은 보조 창은 그냥 닫는다
                if window.label() != "main" {
                    return;
                }
                let state = window.state::<AppState>();
                let dirty = state.editor.lock().map(|ed| ed.is_dirty()).unwrap_or(false);
                if dirty || state.editing.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.emit("sf:close-requested", ());
                } else {
                    // 저장할 것이 없으니 복구본도 필요 없다
                    let _ = session::clear_recovery(window.app_handle().clone());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::get_document,
            commands::apply_command,
            commands::amend_command,
            commands::editor_status,
            commands::undo,
            commands::redo,
            commands::render_slide,
            commands::runtime_css,
            file_commands::file_info,
            file_commands::new_document,
            file_commands::open_document_dialog,
            file_commands::open_recent_document,
            file_commands::open_startup_document,
            file_commands::save_document,
            file_commands::save_document_as,
            file_commands::export_html_dialog,
            file_commands::export_site_dialog,
            file_commands::pick_compare_document,
            file_commands::export_handout_dialog,
            export_commands::pick_export_pdf,
            export_commands::pick_export_images,
            export_commands::pick_export_gif,
            export_commands::pick_export_video,
            export_commands::export_pdf,
            export_commands::export_images,
            export_commands::export_gif,
            export_commands::export_video,
            export_commands::print_page,
            commands::add_asset,
            commands::get_asset,
            fonts::list_system_fonts,
            fonts::import_font,
            commands::render_show_deck,
            commands::shape_geom,
            commands::shape_preview_svg,
            commands::shape_catalog,
            commands::shape_outline,
            commands::merge_shapes_command,
            recent::recent_files,
            recent::set_recent_pinned,
            recent::remove_recent,
            session::autosave,
            session::recovery_info,
            session::restore_recovery,
            session::clear_recovery,
            session::list_versions,
            session::save_version_snapshot,
            session::restore_version,
            session::quit_app,
            session::set_editing,
            window_commands::open_new_window,
            window_commands::arrange_windows,
        ])
        .run(tauri::generate_context!())
        .expect("SlideFlow 실행 중 오류");
}

#[cfg(test)]
mod tests {
    use super::parse_byte_range;

    #[test]
    fn parses_byte_ranges() {
        assert_eq!(parse_byte_range("bytes=0-99", 500), Some((0, 99)));
        assert_eq!(parse_byte_range("bytes=100-", 500), Some((100, 499)));
        assert_eq!(parse_byte_range("bytes=-50", 500), Some((450, 499)));
        assert_eq!(parse_byte_range("bytes=0-9999", 500), Some((0, 499)));
        assert_eq!(parse_byte_range("bytes=500-", 500), None);
        assert_eq!(parse_byte_range("bytes=0-1", 0), None);
    }
}
