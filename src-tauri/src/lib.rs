//! SlideFlow Tauri 셸. 창·메뉴·파일 다이얼로그·IPC를 담당하고,
//! 문서 모델과 편집 로직은 `slideflow-core`에 위임한다 (DESIGN.md §2).

mod commands;
mod export_commands;
mod file_commands;
mod fonts;
mod recent;
mod session;

use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use slideflow_core::{Editor, MemoryAssets, sample};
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
}

#[derive(Default)]
pub struct FileState {
    pub path: Option<PathBuf>,
    pub from_html: bool,
    /// 시작 인자로 받은 파일 (파일 연결). 프런트가 한 번 가져간다.
    pub startup: Option<PathBuf>,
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
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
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
            file_commands::open_document,
            file_commands::save_document,
            file_commands::export_html,
            file_commands::export_site,
            export_commands::export_pdf,
            export_commands::export_images,
            export_commands::print_page,
            commands::add_asset,
            commands::get_asset,
            fonts::list_system_fonts,
            fonts::import_font,
            commands::render_show_deck,
            commands::shape_geom,
            commands::shape_preview_svg,
            commands::shape_catalog,
            recent::recent_files,
            recent::set_recent_pinned,
            recent::remove_recent,
            session::autosave,
            session::recovery_info,
            session::restore_recovery,
            session::clear_recovery,
            session::startup_path,
            session::quit_app,
            session::set_editing,
        ])
        .run(tauri::generate_context!())
        .expect("SlideFlow 실행 중 오류");
}
