//! 자동 저장(복구본), 닫을 때 저장 확인, 시작 인자로 받은 파일 열기(.sflow 파일 연결).
//!
//! 복구본은 사용자의 파일을 덮어쓰지 않고 앱 데이터 폴더에 따로 둔다:
//! `<app_data>/recovery/recovery.sflow` + `recovery.json`(원래 경로·시각).
//! 정상적으로 저장했거나 변경을 버리고 닫으면 지운다. 다음 실행 때 남아 있으면 복구를 묻는다.

use std::fs::File;
use std::io::BufWriter;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use slideflow_core::format::sflow;
use tauri::{AppHandle, Manager, State};

use crate::AppState;
use crate::file_commands::{FileInfo, info, lock};

type IpcResult<T> = Result<T, String>;

/// 복구본 정보 (recovery.json).
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryInfo {
    /// 원래 문서 경로 (아직 저장 안 한 문서면 None)
    path: Option<String>,
    /// 자동 저장 시각 (유닉스 ms)
    saved_at: u64,
    title: String,
}

fn recovery_dir(app: &AppHandle) -> IpcResult<PathBuf> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("recovery");
    std::fs::create_dir_all(&dir).map_err(|e| format!("복구 폴더를 만들 수 없음: {e}"))?;
    Ok(dir)
}

/// 변경 사항이 있으면 복구본을 쓴다. 썼으면 true.
#[tauri::command]
pub async fn autosave(app: AppHandle, state: State<'_, AppState>) -> IpcResult<bool> {
    let (doc, assets, saved_path) = {
        let ed = lock(&state.editor)?;
        if !ed.is_dirty() {
            return Ok(false);
        }
        let assets = lock(&state.assets)?;
        let path = lock(&state.file)?.path.as_ref().map(|p| p.display().to_string());
        (ed.doc().clone(), assets.clone(), path)
    };
    let dir = recovery_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<bool> {
        let tmp = dir.join("recovery.sflow.tmp");
        let f = File::create(&tmp).map_err(|e| e.to_string())?;
        sflow::save(BufWriter::new(f), &doc, &assets).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, dir.join("recovery.sflow")).map_err(|e| e.to_string())?;
        let meta = RecoveryInfo {
            path: saved_path,
            saved_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
            title: doc.meta.title.clone(),
        };
        std::fs::write(dir.join("recovery.json"), serde_json::to_vec(&meta).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| format!("자동 저장 실패: {e}"))?
}

/// 남아 있는 복구본 (지난 실행이 저장하지 않고 끝났을 때).
#[tauri::command]
pub fn recovery_info(app: AppHandle) -> IpcResult<Option<RecoveryInfo>> {
    let dir = recovery_dir(&app)?;
    if !dir.join("recovery.sflow").exists() {
        return Ok(None);
    }
    let meta = std::fs::read(dir.join("recovery.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok());
    Ok(meta)
}

/// 복구본을 연다. 원래 경로를 이어받고, 저장 필요 상태로 둔다.
#[tauri::command]
pub async fn restore_recovery(app: AppHandle, state: State<'_, AppState>) -> IpcResult<FileInfo> {
    let dir = recovery_dir(&app)?;
    let (mut doc, assets, meta) = tauri::async_runtime::spawn_blocking(move || -> IpcResult<_> {
        let meta: Option<RecoveryInfo> = std::fs::read(dir.join("recovery.json"))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok());
        let f = File::open(dir.join("recovery.sflow")).map_err(|e| format!("복구본을 열 수 없음: {e}"))?;
        let (doc, assets) = sflow::load(f).map_err(|e| e.to_string())?;
        Ok((doc, assets, meta))
    })
    .await
    .map_err(|e| format!("복구 작업 실패: {e}"))??;
    doc.ensure_master();
    {
        let mut ed = lock(&state.editor)?;
        ed.replace_doc(doc);
        ed.mutate_untracked(|_| ());
    }
    *lock(&state.assets)? = assets;
    state.doc_gen.fetch_add(1, Ordering::Relaxed);
    {
        let mut file = lock(&state.file)?;
        file.path = meta.and_then(|m| m.path).map(PathBuf::from);
        file.from_html = false;
    }
    info(&state)
}

#[tauri::command]
pub fn clear_recovery(app: AppHandle) -> IpcResult<()> {
    let dir = recovery_dir(&app)?;
    let _ = std::fs::remove_file(dir.join("recovery.sflow"));
    let _ = std::fs::remove_file(dir.join("recovery.json"));
    Ok(())
}

/// 시작 인자로 받은 문서 경로 (파일 연결로 더블클릭해 열었을 때). 한 번만 돌려준다.
#[tauri::command]
pub fn startup_path(state: State<'_, AppState>) -> IpcResult<Option<String>> {
    Ok(lock(&state.file)?.startup.take().map(|p| p.display().to_string()))
}

/// 프런트가 텍스트·노트 편집을 시작하거나 끝낼 때 알린다. 편집 중이면 닫기를 프런트에 먼저 묻는다.
#[tauri::command]
pub fn set_editing(state: State<'_, AppState>, editing: bool) {
    state.editing.store(editing, std::sync::atomic::Ordering::Relaxed);
}

/// 닫기 확인 뒤 실제로 끝낸다 (프런트가 저장/버리기를 정한 다음 호출).
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    if let Ok(dir) = recovery_dir(&app) {
        let _ = std::fs::remove_file(dir.join("recovery.sflow"));
        let _ = std::fs::remove_file(dir.join("recovery.json"));
    }
    app.exit(0);
}

/// 명령줄 첫 인자 중 .sflow / .html 파일.
pub fn startup_arg() -> Option<PathBuf> {
    std::env::args_os().skip(1).map(PathBuf::from).find(|p| {
        p.is_file()
            && p.extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .is_some_and(|e| matches!(e.as_str(), "sflow" | "html" | "htm"))
    })
}
