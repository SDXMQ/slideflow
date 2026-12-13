//! 파일 IPC: 새로 만들기 / 열기(.sflow, 내보낸 .html) / 저장(.sflow) / HTML·웹사이트(zip) 내보내기.
//! 경로는 프런트가 파일 대화상자(tauri-plugin-dialog)로 고른 것을 받는다.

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

/// `.sflow`, SlideFlow 가 내보낸 `.html`, PowerPoint `.pptx` 열기.
#[tauri::command]
pub async fn open_document(app: tauri::AppHandle, state: State<'_, AppState>, path: String) -> IpcResult<FileInfo> {
    let p = PathBuf::from(&path);
    let p_io = p.clone();
    let (doc, assets, saved_path, from_html) = tauri::async_runtime::spawn_blocking(move || -> IpcResult<_> {
        let is_html = matches!(ext(&p_io).as_deref(), Some("html" | "htm"));
        if is_html {
            let text = std::fs::read_to_string(&p_io).map_err(|e| format!("파일을 읽을 수 없음: {e}"))?;
            let (doc, assets) = html_import::import(&text).map_err(|e| e.to_string())?;
            // HTML 원본에 덮어쓰지 않도록 저장 경로는 비워 둔다 (다음 저장 때 .sflow 경로를 묻는다).
            Ok((doc, assets, None, true))
        } else if ext(&p_io).as_deref() == Some("pptx") {
            // PowerPoint 원본은 덮어쓰지 않는다 (다음 저장 때 .sflow 경로를 묻는다).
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
    replace(&state, doc, assets, saved_path, from_html)?;
    crate::recent::touch(&app, &p);
    info(&state)
}

/// `.sflow` 저장. path 가 없으면 마지막 경로에 저장, 그것도 없으면 "NO_PATH" 오류.
#[tauri::command]
pub async fn save_document(app: tauri::AppHandle, state: State<'_, AppState>, path: Option<String>) -> IpcResult<FileInfo> {
    let target = match path {
        Some(p) => with_ext(PathBuf::from(p), sflow::EXTENSION),
        None => lock(&state.file)?.path.clone().ok_or("NO_PATH")?,
    };
    let (doc, assets, rev) = {
        let ed = lock(&state.editor)?;
        let assets = lock(&state.assets)?;
        (ed.doc().clone(), assets.clone(), ed.revision())
    };
    let target_io = target.clone();
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<()> {
        // 임시 파일에 쓰고 바꿔치기: 저장 중 실패해도 기존 파일이 깨지지 않게.
        let tmp = target_io.with_extension("sflow.tmp");
        let f = File::create(&tmp).map_err(|e| format!("파일을 만들 수 없음: {e}"))?;
        sflow::save(BufWriter::new(f), &doc, &assets).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            e.to_string()
        })?;
        std::fs::rename(&tmp, &target_io).map_err(|e| format!("저장 실패: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("저장 작업 실패: {e}"))??;
    lock(&state.editor)?.mark_saved_revision(rev);
    crate::recent::touch(&app, &target);
    {
        let mut file = lock(&state.file)?;
        file.path = Some(target);
        file.from_html = false;
    }
    // 저장했으니 복구본은 낡았다
    let _ = crate::session::clear_recovery(app);
    info(&state)
}

/// 단일 HTML 내보내기 (소스 JSON·런타임 포함).
/// `image_quality`: 이미지를 표시 크기 2배까지 줄이고 이 품질(1~100)의 WebP 로 다시 압축 (DESIGN §6).
/// None 이면 원본 이미지를 그대로 넣는다.
#[tauri::command]
pub async fn export_html(state: State<'_, AppState>, path: String, image_quality: Option<f32>) -> IpcResult<String> {
    let target = with_ext(PathBuf::from(path), "html");
    let (doc, assets) = {
        let ed = lock(&state.editor)?;
        let assets = lock(&state.assets)?;
        (ed.doc().clone(), assets.clone())
    };
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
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
    .map_err(|e| format!("내보내기 작업 실패: {e}"))?
}

/// 웹사이트 zip 내보내기: index.html, css/, js/, assets/ 로 나눈다 (core `export::site`).
/// 에셋은 원본 파일 그대로 넣는다.
#[tauri::command]
pub async fn export_site(state: State<'_, AppState>, path: String) -> IpcResult<String> {
    let target = with_ext(PathBuf::from(path), "zip");
    let (doc, assets) = {
        let ed = lock(&state.editor)?;
        let assets = lock(&state.assets)?;
        (ed.doc().clone(), assets.clone())
    };
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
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
    .map_err(|e| format!("내보내기 작업 실패: {e}"))?
}

fn ext(p: &Path) -> Option<String> {
    p.extension().map(|e| e.to_string_lossy().to_lowercase())
}

fn with_ext(p: PathBuf, want: &str) -> PathBuf {
    if ext(&p).as_deref() == Some(want) {
        p
    } else {
        p.with_extension(want)
    }
}
