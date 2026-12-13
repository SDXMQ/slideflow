//! 최근 항목·즐겨찾기 (시작 화면). `<app_data>/recent.json` 에 경로와 연 시각만 적는다.
//! 파일 내용은 읽지 않는다. 수정한 날짜는 목록을 보여 줄 때 파일 시스템에서 읽는다.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

type IpcResult<T> = Result<T, String>;

/// 최근 목록 최대 길이 (즐겨찾기는 이 수와 상관없이 남는다)
const MAX_RECENT: usize = 50;

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Entry {
    path: String,
    opened_at: u64,
    #[serde(default)]
    pinned: bool,
}

/// 시작 화면에 보이는 항목
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFile {
    path: String,
    name: String,
    folder: String,
    opened_at: u64,
    /// 파일 수정 시각 (ms). 파일이 없으면 None
    modified: Option<u64>,
    exists: bool,
    pinned: bool,
}

fn store(app: &AppHandle) -> IpcResult<PathBuf> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("recent.json"))
}

fn load(app: &AppHandle) -> Vec<Entry> {
    store(app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn write(app: &AppHandle, list: &[Entry]) -> IpcResult<()> {
    let text = serde_json::to_string(list).map_err(|e| e.to_string())?;
    std::fs::write(store(app)?, text).map_err(|e| e.to_string())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn ms(t: SystemTime) -> Option<u64> {
    t.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as u64)
}

/// 같은 파일인지 (Windows 는 대소문자를 가리지 않는다)
fn same(a: &str, b: &str) -> bool {
    if cfg!(windows) { a.eq_ignore_ascii_case(b) } else { a == b }
}

/// 파일을 열거나 저장하면 목록 맨 앞으로. 실패해도 파일 작업은 계속한다
pub(crate) fn touch(app: &AppHandle, path: &Path) {
    let path = path.display().to_string();
    let mut list = load(app);
    let pinned = list.iter().any(|e| same(&e.path, &path) && e.pinned);
    list.retain(|e| !same(&e.path, &path));
    list.insert(
        0,
        Entry {
            path,
            opened_at: now_ms(),
            pinned,
        },
    );
    // 즐겨찾기가 아닌 오래된 항목부터 덜어 낸다
    let mut kept = 0;
    list.retain(|e| {
        kept += 1;
        e.pinned || kept <= MAX_RECENT
    });
    let _ = write(app, &list);
}

fn is_in_list(list: &[Entry], path: &Path) -> bool {
    let target = path.to_string_lossy();
    list.iter().any(|e| same(&e.path, &target))
}

/// 최근 파일 목록(`recent.json`)에 등록된 경로인지 확인한다 (임의 경로 IPC 열기 방지).
pub(crate) fn is_known(app: &AppHandle, path: &Path) -> bool {
    is_in_list(&load(app), path)
}

#[tauri::command]
pub fn recent_files(app: AppHandle) -> Vec<RecentFile> {
    load(&app)
        .into_iter()
        .map(|e| {
            let p = PathBuf::from(&e.path);
            let meta = std::fs::metadata(&p).ok();
            RecentFile {
                name: p
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| e.path.clone()),
                folder: p.parent().map(|d| d.display().to_string()).unwrap_or_default(),
                opened_at: e.opened_at,
                modified: meta.as_ref().and_then(|m| m.modified().ok()).and_then(ms),
                exists: meta.is_some(),
                pinned: e.pinned,
                path: e.path,
            }
        })
        .collect()
}

#[tauri::command]
pub fn set_recent_pinned(app: AppHandle, path: String, pinned: bool) -> IpcResult<()> {
    let mut list = load(&app);
    for e in list.iter_mut().filter(|e| same(&e.path, &path)) {
        e.pinned = pinned;
    }
    write(&app, &list)
}

/// 목록에서만 뺀다 (파일은 지우지 않는다)
#[tauri::command]
pub fn remove_recent(app: AppHandle, path: String) -> IpcResult<()> {
    let mut list = load(&app);
    list.retain(|e| !same(&e.path, &path));
    write(&app, &list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_known_recent_paths() {
        let list = vec![Entry {
            path: r"C:\Talks\deck.sflow".into(),
            opened_at: 1,
            pinned: false,
        }];
        assert!(is_in_list(&list, Path::new(r"C:\Talks\deck.sflow")));
        if cfg!(windows) {
            assert!(is_in_list(&list, Path::new(r"c:\talks\DECK.sflow")));
        }
        assert!(!is_in_list(&list, Path::new(r"C:\Secret\other.sflow")));
    }
}
