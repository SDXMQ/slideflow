//! SlideFlow Tauri 셸. 창·메뉴·파일 다이얼로그·IPC를 담당하고,
//! 문서 모델과 편집 로직은 `slideflow-core`에 위임한다 (DESIGN.md §2).

mod commands;
mod file_commands;

use std::path::PathBuf;
use std::sync::Mutex;

use slideflow_core::{Editor, MemoryAssets, sample};

/// 앱 전체에서 공유하는 편집 상태. 영속 상태의 단일 원본 (DESIGN.md §3).
pub struct AppState {
    pub editor: Mutex<Editor>,
    pub assets: Mutex<MemoryAssets>,
    /// 현재 문서의 파일 경로 등 (file_commands)
    pub file: Mutex<FileState>,
}

#[derive(Default)]
pub struct FileState {
    pub path: Option<PathBuf>,
    pub from_html: bool,
}

impl AppState {
    fn new() -> Self {
        Self {
            // 첫 실행 시 데모 덱을 연다. 파일 열기는 M1b에서 추가.
            editor: Mutex::new(Editor::new(sample::demo())),
            assets: Mutex::new(MemoryAssets::default()),
            file: Mutex::new(FileState::default()),
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::get_document,
            commands::apply_command,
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
            commands::add_asset,
            commands::render_show_deck,
            commands::render_preview,
        ])
        .run(tauri::generate_context!())
        .expect("SlideFlow 실행 중 오류");
}
