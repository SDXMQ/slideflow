//! SlideFlow Tauri 셸. 창·메뉴·파일 다이얼로그·IPC를 담당하고,
//! 문서 모델과 편집 로직은 `slideflow-core`에 위임한다 (DESIGN.md §2).

/// 프런트엔드가 셸/코어 연결을 확인할 때 쓰는 최소 IPC 명령.
#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        name: "SlideFlow",
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[derive(serde::Serialize)]
struct AppInfo {
    name: &'static str,
    version: &'static str,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!())
        .expect("SlideFlow 실행 중 오류");
}
