//! 프런트엔드에서 호출하는 IPC 명령. 에러는 코어의 한국어 메시지를 문자열로 넘긴다.

use std::sync::atomic::Ordering;

use serde::Serialize;
use slideflow_core::assets::{AssetStore, MemoryAssets, register_asset};
use slideflow_core::export::html::{AssetResolver, DataUriResolver, RUNTIME_CSS, render_slide_fragment};
use slideflow_core::model::{Asset, AssetKind, ShapeKind};
use slideflow_core::{Command, Editor, Presentation};
use tauri::{Emitter, State};

use crate::AppState;

type IpcResult<T> = Result<T, String>;

#[derive(Serialize)]
pub struct AppInfo {
    name: &'static str,
    version: &'static str,
}

/// Undo/Redo 버튼과 저장 표시에 쓰는 편집기 상태.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorStatus {
    can_undo: bool,
    can_redo: bool,
    dirty: bool,
}

impl EditorStatus {
    fn of(editor: &Editor) -> Self {
        Self {
            can_undo: editor.can_undo(),
            can_redo: editor.can_redo(),
            dirty: editor.is_dirty(),
        }
    }
}

fn editor<'a>(state: &'a State<'_, AppState>) -> IpcResult<std::sync::MutexGuard<'a, Editor>> {
    state.editor.lock().map_err(|_| "편집기 상태 잠금 실패".to_string())
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        name: "SlideFlow",
        version: env!("CARGO_PKG_VERSION"),
    }
}

/// 현재 문서 전체 (JSON).
#[tauri::command]
pub fn get_document(state: State<'_, AppState>) -> IpcResult<Presentation> {
    Ok(editor(&state)?.doc().clone())
}

/// 커맨드 1회 커밋 → Undo 1단계 (DESIGN.md §3 pointerup 커밋).
#[tauri::command]
pub fn apply_command(
    app: tauri::AppHandle,
    window: tauri::Window,
    state: State<'_, AppState>,
    command: Command,
) -> IpcResult<EditorStatus> {
    let status = {
        let mut ed = editor(&state)?;
        ed.apply(command).map_err(|e| e.to_string())?;
        EditorStatus::of(&ed)
    };
    let _ = app.emit("sf:doc-changed", window.label());
    Ok(status)
}

/// 직전 Undo 단계에 덧붙여 적용 (자동 맞춤 높이 조정 등).
#[tauri::command]
pub fn amend_command(
    app: tauri::AppHandle,
    window: tauri::Window,
    state: State<'_, AppState>,
    command: Command,
) -> IpcResult<EditorStatus> {
    let status = {
        let mut ed = editor(&state)?;
        ed.amend(command).map_err(|e| e.to_string())?;
        EditorStatus::of(&ed)
    };
    let _ = app.emit("sf:doc-changed", window.label());
    Ok(status)
}

/// 현재 Undo/Redo/저장 상태.
#[tauri::command]
pub fn editor_status(state: State<'_, AppState>) -> IpcResult<EditorStatus> {
    Ok(EditorStatus::of(&*editor(&state)?))
}

#[tauri::command]
pub fn undo(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<EditorStatus> {
    let status = {
        let mut ed = editor(&state)?;
        ed.undo();
        EditorStatus::of(&ed)
    };
    let _ = app.emit("sf:doc-changed", window.label());
    Ok(status)
}

#[tauri::command]
pub fn redo(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<EditorStatus> {
    let status = {
        let mut ed = editor(&state)?;
        ed.redo();
        EditorStatus::of(&ed)
    };
    let _ = app.emit("sf:doc-changed", window.label());
    Ok(status)
}

/// 에셋 바이트를 Base64 로 인라인하지 않고 커스텀 프로토콜(`sf-asset`) URL 로 가리킨다.
pub(crate) struct AppAssetResolver<'a> {
    pub(crate) assets: &'a MemoryAssets,
    pub(crate) doc_gen: u64,
}

pub(crate) fn asset_url(doc_gen: u64, asset_id: &str) -> String {
    if cfg!(target_os = "windows") {
        format!("http://sf-asset.localhost/{doc_gen}/{asset_id}")
    } else {
        format!("sf-asset://localhost/{doc_gen}/{asset_id}")
    }
}

impl AssetResolver for AppAssetResolver<'_> {
    fn url(&self, asset: &Asset) -> Option<String> {
        self.assets.get(&asset.path)?;
        Some(asset_url(self.doc_gen, &asset.id))
    }

    fn bytes(&self, asset: &Asset) -> Option<&[u8]> {
        self.assets.get(&asset.path)
    }
}

/// 내보내기와 같은 마크업의 슬라이드 조각. 캔버스가 innerHTML로 그린다.
/// 기본은 `sf-asset` URL 로 참조하고, SVG foreignObject 래스터화 등 인라인이 필요할 때만 `inline_assets: true` 를 쓴다.
#[tauri::command]
pub fn render_slide(state: State<'_, AppState>, slide_id: String, inline_assets: Option<bool>) -> IpcResult<String> {
    let ed = editor(&state)?;
    let assets = state.assets.lock().map_err(|_| "에셋 잠금 실패".to_string())?;
    let html = if inline_assets.unwrap_or(false) {
        render_slide_fragment(ed.doc(), &slide_id, &DataUriResolver(&*assets))
    } else {
        let doc_gen = state.doc_gen.load(Ordering::Relaxed);
        render_slide_fragment(ed.doc(), &slide_id, &AppAssetResolver { assets: &assets, doc_gen })
    };
    html.ok_or_else(|| format!("슬라이드를 찾을 수 없음: {slide_id}"))
}

/// 캔버스에 주입할 런타임 CSS (내보낸 HTML과 동일 렌더링).
#[tauri::command]
pub fn runtime_css() -> &'static str {
    RUNTIME_CSS
}

/// 에셋 등록 (삽입 탭: 그림·비디오·오디오). 본문은 파일 바이트(raw), 메타데이터는 헤더:
/// `x-sf-kind`(image|video|audio|model), `x-sf-mime`, 선택 `x-sf-width`/`x-sf-height`.
/// Undo 기록 없이 문서 에셋 목록과 메모리 에셋 저장소에 추가하고 에셋을 돌려준다.
#[tauri::command]
pub fn add_asset(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> IpcResult<Asset> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("에셋 본문은 바이트여야 함".into());
    };
    if bytes.is_empty() {
        return Err("빈 파일".into());
    }
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
    let kind = match header("x-sf-kind") {
        "image" => AssetKind::Image,
        "video" => AssetKind::Video,
        "audio" => AssetKind::Audio,
        "model" => AssetKind::Model,
        other => return Err(format!("지원하지 않는 에셋 종류: {other}")),
    };
    let mime = header("x-sf-mime");
    let mime_ok = !mime.is_empty()
        && mime.len() <= 100
        && mime
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '+' | '-' | '.'));
    if !mime_ok {
        return Err(format!("잘못된 MIME 형식: {mime}"));
    }
    let size = match (header("x-sf-width").parse::<u32>(), header("x-sf-height").parse::<u32>()) {
        (Ok(w), Ok(h)) if w > 0 && h > 0 => Some((w, h)),
        _ => None,
    };
    let mut ed = editor(&state)?;
    let mut assets = state.assets.lock().map_err(|_| "에셋 잠금 실패".to_string())?;
    Ok(ed.mutate_untracked(|doc| register_asset(doc, &mut assets, kind, mime, bytes.clone(), size)))
}

/// 에셋 바이트 (3D 모델 보기 창이 정지 그림을 다시 만들 때). 본문은 raw 바이트.
#[tauri::command]
pub fn get_asset(state: State<'_, AppState>, asset_id: String) -> IpcResult<tauri::ipc::Response> {
    let ed = editor(&state)?;
    let asset = ed.doc().asset(&asset_id).ok_or_else(|| format!("에셋 없음: {asset_id}"))?;
    let assets = state.assets.lock().map_err(|_| "에셋 잠금 실패".to_string())?;
    let bytes = assets.get(&asset.path).ok_or_else(|| format!("에셋 바이트 없음: {asset_id}"))?;
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

/// 슬라이드 쇼용 덱 마크업 (`<div class="sf-deck">…</div>`, 런타임·소스 JSON 없음).
/// UI 가 번들한 런타임으로 실행한다 (CSP: 인라인 스크립트 없이).
#[tauri::command]
pub fn render_show_deck(state: State<'_, AppState>) -> IpcResult<String> {
    let ed = editor(&state)?;
    let assets = state.assets.lock().map_err(|_| "에셋 잠금 실패".to_string())?;
    let doc_gen = state.doc_gen.load(Ordering::Relaxed);
    Ok(slideflow_core::export::html::render_deck_markup(
        ed.doc(),
        &AppAssetResolver { assets: &assets, doc_gen },
    ))
}

/// 도형 편집 정보 (윤곽·조절 핸들·조절값). 캔버스의 노란 핸들과 끄는 동안 미리보기에 쓴다.
#[tauri::command]
pub fn shape_geom(kind: ShapeKind, adjust: Vec<f32>, flip_h: bool, flip_v: bool, w: f32, h: f32) -> serde_json::Value {
    slideflow_core::export::shapes::edit_info(kind, &adjust, flip_h, flip_v, w, h)
}

/// 조절점을 끄는 동안 바뀐 모양: 문서는 그대로 두고 조절값만 바꾼 도형 SVG.
/// 캔버스는 이 경로들로 렌더된 도형의 경로를 바로 바꿔 끄는 동안 모양이 따라오게 한다.
#[tauri::command]
pub fn shape_preview_svg(state: State<'_, AppState>, element_id: String, adjust: Vec<f32>) -> IpcResult<String> {
    let ed = editor(&state)?;
    let el = ed.doc().element(&element_id).ok_or_else(|| "요소를 찾을 수 없습니다".to_string())?;
    Ok(slideflow_core::export::shapes::preview_svg(el, &adjust))
}

/// 점 편집을 시작할 때: 도형의 모양을 경로 도형 내용으로 (문서는 그대로)
#[tauri::command]
pub fn shape_outline(state: State<'_, AppState>, element_id: String) -> IpcResult<slideflow_core::model::PathContent> {
    let ed = editor(&state)?;
    let el = ed.doc().element(&element_id).ok_or_else(|| "요소를 찾을 수 없습니다".to_string())?;
    slideflow_core::shape_ops::outline(el).ok_or_else(|| "점을 편집할 수 없는 개체입니다".to_string())
}

/// 도형 병합 (합치기·결합·조각·교차·빼기) 커맨드를 만든다. 첫 요소가 결과를 이어받는다.
/// UI 가 apply_command 로 적용한다 (Undo 1단계, 다른 명령과 같은 줄에서).
#[tauri::command]
pub fn merge_shapes_command(
    state: State<'_, AppState>,
    element_ids: Vec<String>,
    op: slideflow_core::shape_ops::MergeOp,
) -> IpcResult<Command> {
    let ed = editor(&state)?;
    slideflow_core::shape_ops::merge_command(ed.doc(), &element_ids, op)
}

/// 삽입 갤러리 미리보기 (모든 도형, size×size)
#[tauri::command]
pub fn shape_catalog(size: f32) -> serde_json::Value {
    slideflow_core::export::shapes::catalog(size.clamp(8.0, 200.0))
}
