//! 파일 IPC: 새로 만들기 / 열기(.sflow, 내보낸 .html, .pptx) / 저장(.sflow) / HTML·웹사이트(zip) 내보내기.
//! 보안상 열기·다른 이름으로 저장·내보내기 경로는 Rust 측 네이티브 대화상자 또는 최근 목록·시작 인자 검증을 통해서만 허용한다.

use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use serde::Serialize;
use slideflow_core::export::html::{DataUriResolver, ExportOptions, render_deck};
use slideflow_core::export::images::OptimizedImages;
use slideflow_core::export::site;
use slideflow_core::format::sflow;
use slideflow_core::import::html as html_import;
use slideflow_core::import::pptx as pptx_import;
use slideflow_core::model::{Element, Theme};
use slideflow_core::{Command, MemoryAssets, Presentation};
use tauri::State;
use tauri_plugin_dialog::DialogExt;

use crate::AppState;

type IpcResult<T> = Result<T, String>;

/// 현재 문서의 파일 정보.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FileInfo {
    /// 저장된 .sflow 경로 (없으면 아직 저장 안 함)
    path: Option<String>,
    /// HTML 에서 연 문서면 true (이미지가 압축본일 수 있음, DESIGN §5)
    from_html: bool,
}

pub(crate) fn lock<T>(m: &std::sync::Mutex<T>) -> IpcResult<std::sync::MutexGuard<'_, T>> {
    m.lock().map_err(|_| "상태 잠금 실패".to_string())
}

pub(crate) fn info(state: &AppState) -> IpcResult<FileInfo> {
    let file = lock(&state.file)?;
    Ok(FileInfo {
        path: file.path.as_ref().map(|p| p.display().to_string()),
        from_html: file.from_html,
    })
}

pub(crate) fn replace(
    state: &AppState,
    mut doc: Presentation,
    assets: MemoryAssets,
    path: Option<PathBuf>,
    from_html: bool,
) -> IpcResult<()> {
    // 마스터가 없는 예전 문서도 레이아웃을 쓸 수 있게 (저장 전에는 바뀐 것으로 치지 않는다)
    doc.ensure_master();
    lock(&state.editor)?.replace_doc(doc);
    *lock(&state.assets)? = assets;
    state.doc_gen.fetch_add(1, Ordering::Relaxed);
    let mut file = lock(&state.file)?;
    file.path = path;
    file.from_html = from_html;
    Ok(())
}

#[tauri::command]
pub fn file_info(state: State<'_, AppState>) -> IpcResult<FileInfo> {
    info(&state)
}

/// 새 문서. 서식 파일(시작 화면 "새로 만들기")이면 테마와 첫 슬라이드 요소를 받는다.
/// 요소는 명령과 같은 검사를 거쳐 들어가고, 실행 취소 기록 없이 시작한다.
#[tauri::command]
pub fn new_document(state: State<'_, AppState>, theme: Option<Theme>, elements: Option<Vec<Element>>) -> IpcResult<FileInfo> {
    let mut doc = Presentation::new("제목 없는 프레젠테이션");
    if let Some(theme) = theme {
        Command::SetTheme { theme }.apply(&mut doc).map_err(|e| e.to_string())?;
    }
    let slide_id = doc.slides[0].id.clone();
    for element in elements.unwrap_or_default() {
        Command::InsertElement {
            slide_id: slide_id.clone(),
            index: None,
            element,
        }
        .apply(&mut doc)
        .map_err(|e| e.to_string())?;
    }
    // 첫 슬라이드는 "제목 슬라이드" 레이아웃을 따른다 (넣은 텍스트 상자가 개체 틀이 된다)
    doc.ensure_master();
    if let Some(title) = doc.layouts.get(1).map(|l| l.id.clone()) {
        doc.apply_layout(&slide_id, &title).map_err(|e| e.to_string())?;
    }
    replace(&state, doc, MemoryAssets::default(), None, false)?;
    info(&state)
}

/// 문서 제목을 파일 이름에 안전하게 쓸 수 있도록 Windows 금지 문자를 정리한다.
pub(crate) fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c: char| c.is_whitespace() || c == '.');
    if trimmed.is_empty() {
        "프레젠테이션".into()
    } else {
        trimmed.to_string()
    }
}

async fn open_path(app: &tauri::AppHandle, state: &AppState, p: PathBuf) -> IpcResult<FileInfo> {
    let p_io = p.clone();
    let (doc, assets, saved_path, from_html) = tauri::async_runtime::spawn_blocking(move || -> IpcResult<_> {
        let is_html = matches!(ext(&p_io).as_deref(), Some("html" | "htm"));
        if is_html {
            let text = std::fs::read_to_string(&p_io).map_err(|e| format!("파일을 읽을 수 없음: {e}"))?;
            let (doc, assets) = html_import::import(&text).map_err(|e| e.to_string())?;
            // HTML 원본에 덮어쓰지 않도록 저장 경로는 비워 둔다 (다음 저장 때 .sflow 경로를 묻는다).
            Ok((doc, assets, None, true))
        } else if ext(&p_io).as_deref() == Some("pptx") {
            // PPTX 원본은 덮어쓰지 않는다 (다음 저장 때 .sflow 경로를 묻는다).
            let bytes = std::fs::read(&p_io).map_err(|e| format!("파일을 읽을 수 없음: {e}"))?;
            let (doc, assets) = pptx_import::import(&bytes).map_err(|e| e.to_string())?;
            Ok((doc, assets, None, false))
        } else {
            let f = File::open(&p_io).map_err(|e| format!("파일을 열 수 없음: {e}"))?;
            let (doc, assets) = sflow::load(f).map_err(|e| e.to_string())?;
            Ok((doc, assets, Some(p_io), false))
        }
    })
    .await
    .map_err(|e| format!("열기 작업 실패: {e}"))??;
    replace(state, doc, assets, saved_path, from_html)?;
    crate::recent::touch(app, &p);
    info(state)
}

async fn save_to_path(app: &tauri::AppHandle, state: &AppState, target: PathBuf) -> IpcResult<FileInfo> {
    let (doc, assets, rev) = {
        let ed = lock(&state.editor)?;
        let assets = lock(&state.assets)?;
        (ed.doc().clone(), assets.clone(), ed.revision())
    };
    let target_io = target.clone();
    let app_ver = app.clone();
    let doc_ver = doc.clone();
    let assets_ver = assets.clone();
    let target_ver = target.clone();
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<()> {
        // 임시 파일에 쓰고 바꿔치기: 저장 중 실패해도 기존 파일이 깨지지 않게.
        let tmp = target_io.with_extension("sflow.tmp");
        let f = File::create(&tmp).map_err(|e| format!("파일을 만들 수 없음: {e}"))?;
        sflow::save(BufWriter::new(f), &doc, &assets).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            e.to_string()
        })?;
        std::fs::rename(&tmp, &target_io).map_err(|e| format!("저장 실패: {e}"))?;
        let _ = crate::session::record_version(&app_ver, &doc_ver, &assets_ver, Some(&target_ver), "저장");
        Ok(())
    })
    .await
    .map_err(|e| format!("저장 작업 실패: {e}"))??;
    lock(&state.editor)?.mark_saved_revision(rev);
    crate::recent::touch(app, &target);
    {
        let mut file = lock(&state.file)?;
        file.path = Some(target);
        file.from_html = false;
    }
    // 저장했으니 복구본은 낡았다
    let _ = crate::session::clear_recovery(app.clone());
    info(state)
}

/// Rust 측 열기 대화상자로 `.sflow`, `.html`, `.pptx` 를 선택해 연다. 취소하면 None.
#[tauri::command]
pub async fn open_document_dialog(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<Option<FileInfo>> {
    let app_dlg = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app_dlg
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("열 수 있는 파일", &["sflow", "html", "htm", "pptx"])
            .add_filter("SlideFlow 프레젠테이션", &["sflow"])
            .add_filter("HTML 프레젠테이션", &["html", "htm"])
            .add_filter("PPTX 프레젠테이션", &["pptx"])
            .blocking_pick_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("열기 대화상자 실패: {e}"))?;
    let Some(path) = picked else {
        return Ok(None);
    };
    Ok(Some(open_path(&app, &state, path).await?))
}

/// 최근 파일 목록(`recent.json`)에 등록된 경로만 검증 후 연다.
#[tauri::command]
pub async fn open_recent_document(app: tauri::AppHandle, state: State<'_, AppState>, path: String) -> IpcResult<FileInfo> {
    let p = PathBuf::from(&path);
    if !crate::recent::is_known(&app, &p) {
        return Err("허용되지 않은 최근 파일 경로입니다".into());
    }
    open_path(&app, &state, p).await
}

/// 실행 인자(.sflow/.html 파일 연결)로 받은 시작 파일을 한 번 꺼내 연다.
#[tauri::command]
pub async fn open_startup_document(app: tauri::AppHandle, state: State<'_, AppState>) -> IpcResult<Option<FileInfo>> {
    let startup = lock(&state.file)?.startup.take();
    let Some(p) = startup else {
        return Ok(None);
    };
    Ok(Some(open_path(&app, &state, p).await?))
}

/// 현재 열려 있는 `.sflow` 경로에 저장. 저장한 경로가 없으면 `"NO_PATH"` 오류.
#[tauri::command]
pub async fn save_document(app: tauri::AppHandle, state: State<'_, AppState>) -> IpcResult<FileInfo> {
    let target = lock(&state.file)?.path.clone().ok_or("NO_PATH")?;
    save_to_path(&app, &state, target).await
}

/// Rust 측 저장 대화상자로 새 `.sflow` 경로를 골라 저장. 취소하면 None.
#[tauri::command]
pub async fn save_document_as(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<Option<FileInfo>> {
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let app_dlg = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app_dlg
            .dialog()
            .file()
            .set_parent(&window)
            .set_file_name(format!("{title}.sflow"))
            .add_filter("SlideFlow 프레젠테이션", &["sflow"])
            .blocking_save_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("저장 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(None);
    };
    let target = with_ext(p, sflow::EXTENSION);
    Ok(Some(save_to_path(&app, &state, target).await?))
}

/// Rust 측 저장 대화상자로 단일 HTML 내보내기. 취소하면 None.
#[tauri::command]
pub async fn export_html_dialog(
    app: tauri::AppHandle,
    window: tauri::Window,
    state: State<'_, AppState>,
    image_quality: Option<f32>,
) -> IpcResult<Option<String>> {
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_parent(&window)
            .set_file_name(format!("{title}.html"))
            .add_filter("HTML 프레젠테이션", &["html", "htm"])
            .blocking_save_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("내보내기 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(None);
    };
    let target = with_ext(p, "html");
    let (doc, assets) = {
        let ed = lock(&state.editor)?;
        let assets = lock(&state.assets)?;
        (ed.doc().clone(), assets.clone())
    };
    let out = tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
        let opts = ExportOptions {
            system_fonts: crate::fonts::system_font_files(&doc),
            ..ExportOptions::default()
        };
        let html = match image_quality {
            Some(q) => render_deck(&doc, &OptimizedImages::new(&doc, &assets, q), &opts),
            None => render_deck(&doc, &DataUriResolver(&assets), &opts),
        };
        std::fs::write(&target, html).map_err(|e| format!("내보내기 실패: {e}"))?;
        Ok(target.display().to_string())
    })
    .await
    .map_err(|e| format!("내보내기 작업 실패: {e}"))??;
    Ok(Some(out))
}

/// Rust 측 저장 대화상자로 웹사이트 zip 내보내기. 취소하면 None.
#[tauri::command]
pub async fn export_site_dialog(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<Option<String>> {
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_parent(&window)
            .set_file_name(format!("{title}.zip"))
            .add_filter("웹사이트 (zip)", &["zip"])
            .blocking_save_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("내보내기 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(None);
    };
    let target = with_ext(p, "zip");
    let (doc, assets) = {
        let ed = lock(&state.editor)?;
        let assets = lock(&state.assets)?;
        (ed.doc().clone(), assets.clone())
    };
    let out = tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
        let opts = ExportOptions {
            system_fonts: crate::fonts::system_font_files(&doc),
            ..ExportOptions::default()
        };
        let files = site::render_site(&doc, &assets, &opts);
        let file = File::create(&target).map_err(|e| format!("내보내기 실패: {e}"))?;
        let w = site::write_zip(&files, BufWriter::new(file)).map_err(|e| format!("내보내기 실패: {e}"))?;
        w.into_inner().map_err(|e| format!("내보내기 실패: {}", e.error()))?;
        Ok(target.display().to_string())
    })
    .await
    .map_err(|e| format!("내보내기 작업 실패: {e}"))??;
    Ok(Some(out))
}

pub(crate) fn ext(p: &Path) -> Option<String> {
    p.extension().map(|e| e.to_string_lossy().to_lowercase())
}

pub(crate) fn with_ext(p: PathBuf, want: &str) -> PathBuf {
    if ext(&p).as_deref() == Some(want) {
        p
    } else {
        p.with_extension(want)
    }
}

/// 비교용 외부 프레젠테이션 로드 결과 (현재 편집 상태는 바꾸지 않는다).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareDoc {
    pub name: String,
    pub doc: Presentation,
}

/// 비교할 다른 `.sflow`/`.html`/`.pptx` 파일을 선택해 문서 모델만 읽어 반환한다.
#[tauri::command]
pub async fn pick_compare_document(app: tauri::AppHandle, window: tauri::Window) -> IpcResult<Option<CompareDoc>> {
    let app_dlg = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app_dlg
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("비교할 프레젠테이션", &["sflow", "html", "htm", "pptx"])
            .blocking_pick_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("파일 선택 실패: {e}"))?;
    let Some(path) = picked else {
        return Ok(None);
    };
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string());
    let doc = tauri::async_runtime::spawn_blocking(move || -> IpcResult<Presentation> {
        let doc = match ext(&path).as_deref() {
            Some("html" | "htm") => {
                let text = std::fs::read_to_string(&path).map_err(|e| format!("파일을 읽을 수 없음: {e}"))?;
                html_import::import(&text).map_err(|e| e.to_string())?.0
            }
            Some("pptx") => {
                let bytes = std::fs::read(&path).map_err(|e| format!("파일을 읽을 수 없음: {e}"))?;
                pptx_import::import(&bytes).map_err(|e| e.to_string())?.0
            }
            _ => {
                let f = File::open(&path).map_err(|e| format!("파일을 열 수 없음: {e}"))?;
                sflow::load(f).map_err(|e| e.to_string())?.0
            }
        };
        Ok(doc)
    })
    .await
    .map_err(|e| format!("비교 파일 읽기 실패: {e}"))??;
    Ok(Some(CompareDoc { name, doc }))
}

/// 유인물 HTML 파일 저장 대화상자.
#[tauri::command]
pub async fn export_handout_dialog(
    app: tauri::AppHandle,
    window: tauri::Window,
    state: State<'_, AppState>,
    html: String,
) -> IpcResult<Option<String>> {
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_parent(&window)
            .set_file_name(format!("{title}-유인물.html"))
            .add_filter("유인물 HTML", &["html", "htm"])
            .blocking_save_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("유인물 저장 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(None);
    };
    let target = with_ext(p, "html");
    let target_io = target.clone();
    tauri::async_runtime::spawn_blocking(move || std::fs::write(&target_io, html).map_err(|e| format!("유인물 저장 실패: {e}")))
        .await
        .map_err(|e| format!("유인물 저장 작업 실패: {e}"))??;
    Ok(Some(target.display().to_string()))
}
