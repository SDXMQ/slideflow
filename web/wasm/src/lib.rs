//! 웹 데모용 바인딩. 데스크톱 앱의 Tauri 명령(src-tauri/src/commands.rs 등)과 같은 일을
//! 브라우저 안에서 한다. 파일 경로 대신 바이트를 주고받고, 파일 대화상자·다운로드는 JS 가 맡는다.
//!
//! 구조체와 오류는 JSON 문자열로 넘긴다 (JS 쪽 shim 이 `JSON.parse` 한다).

use std::io::Cursor;

use serde::Serialize;
use slideflow_core::assets::{AssetStore, register_asset};
use slideflow_core::export::html::{DataUriResolver, ExportOptions, RUNTIME_CSS, render_deck, render_deck_markup, render_slide_fragment};
use slideflow_core::export::images::OptimizedImages;
use slideflow_core::fonts::font_info;
use slideflow_core::format::sflow;
use slideflow_core::import::html as html_import;
use slideflow_core::model::AssetKind;
use slideflow_core::{Command, Editor, MemoryAssets, Presentation, sample};
use wasm_bindgen::prelude::*;

type JsResult<T> = Result<T, JsError>;

fn err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

fn json<T: Serialize>(v: &T) -> JsResult<String> {
    serde_json::to_string(v).map_err(err)
}

/// Undo/Redo 버튼과 저장 표시에 쓰는 편집기 상태 (데스크톱과 같은 모양).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EditorStatus {
    can_undo: bool,
    can_redo: bool,
    dirty: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedFont {
    asset: slideflow_core::model::Asset,
    info: slideflow_core::fonts::FontInfo,
    embeddable: bool,
}

/// 브라우저 탭 하나의 편집 세션 (데스크톱의 AppState).
#[wasm_bindgen]
pub struct Session {
    editor: Editor,
    assets: MemoryAssets,
}

impl Default for Session {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl Session {
    /// 데스크톱 첫 실행과 같이 데모 덱으로 시작한다.
    #[wasm_bindgen(constructor)]
    pub fn new() -> Session {
        Session {
            editor: Editor::new(sample::demo()),
            assets: MemoryAssets::default(),
        }
    }

    fn status_json(&self) -> JsResult<String> {
        json(&EditorStatus {
            can_undo: self.editor.can_undo(),
            can_redo: self.editor.can_redo(),
            dirty: self.editor.is_dirty(),
        })
    }

    fn replace(&mut self, doc: Presentation, assets: MemoryAssets) {
        self.editor.replace_doc(doc);
        self.assets = assets;
    }

    #[wasm_bindgen(js_name = getDocument)]
    pub fn get_document(&self) -> JsResult<String> {
        json(self.editor.doc())
    }

    #[wasm_bindgen(js_name = applyCommand)]
    pub fn apply_command(&mut self, command: &str) -> JsResult<String> {
        let cmd: Command = serde_json::from_str(command).map_err(err)?;
        self.editor.apply(cmd).map_err(err)?;
        self.status_json()
    }

    pub fn status(&self) -> JsResult<String> {
        self.status_json()
    }

    pub fn undo(&mut self) -> JsResult<String> {
        self.editor.undo();
        self.status_json()
    }

    pub fn redo(&mut self) -> JsResult<String> {
        self.editor.redo();
        self.status_json()
    }

    #[wasm_bindgen(js_name = renderSlide)]
    pub fn render_slide(&self, slide_id: &str) -> JsResult<String> {
        render_slide_fragment(self.editor.doc(), slide_id, &DataUriResolver(&self.assets))
            .ok_or_else(|| err(format!("슬라이드를 찾을 수 없음: {slide_id}")))
    }

    #[wasm_bindgen(js_name = renderShowDeck)]
    pub fn render_show_deck(&self) -> String {
        render_deck_markup(self.editor.doc(), &DataUriResolver(&self.assets))
    }

    /// 에셋 등록 (그림·비디오·오디오·3D 모델). 돌려주는 값은 Asset JSON.
    #[wasm_bindgen(js_name = addAsset)]
    pub fn add_asset(&mut self, kind: &str, mime: &str, bytes: Vec<u8>, width: u32, height: u32) -> JsResult<String> {
        if bytes.is_empty() {
            return Err(err("빈 파일"));
        }
        let kind = match kind {
            "image" => AssetKind::Image,
            "video" => AssetKind::Video,
            "audio" => AssetKind::Audio,
            "model" => AssetKind::Model,
            other => return Err(err(format!("지원하지 않는 에셋 종류: {other}"))),
        };
        let mime_ok = !mime.is_empty()
            && mime.len() <= 100
            && mime
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '+' | '-' | '.'));
        if !mime_ok {
            return Err(err(format!("잘못된 MIME 형식: {mime}")));
        }
        let size = (width > 0 && height > 0).then_some((width, height));
        let assets = &mut self.assets;
        let asset = self
            .editor
            .mutate_untracked(|doc| register_asset(doc, assets, kind, mime, bytes, size));
        json(&asset)
    }

    #[wasm_bindgen(js_name = getAsset)]
    pub fn get_asset(&self, asset_id: &str) -> JsResult<Vec<u8>> {
        let asset = self
            .editor
            .doc()
            .asset(asset_id)
            .ok_or_else(|| err(format!("에셋 없음: {asset_id}")))?;
        let bytes = self
            .assets
            .get(&asset.path)
            .ok_or_else(|| err(format!("에셋 바이트 없음: {asset_id}")))?;
        Ok(bytes.to_vec())
    }

    /// TTF/OTF 가져오기 → ImportedFont JSON.
    #[wasm_bindgen(js_name = importFont)]
    pub fn import_font(&mut self, bytes: Vec<u8>) -> JsResult<String> {
        let info = font_info(&bytes).ok_or_else(|| err("TTF·OTF 글꼴 파일이 아닙니다"))?;
        let mime = if bytes.starts_with(b"OTTO") { "font/otf" } else { "font/ttf" };
        let assets = &mut self.assets;
        let asset = self
            .editor
            .mutate_untracked(|doc| register_asset(doc, assets, AssetKind::Font, mime, bytes, None));
        json(&ImportedFont {
            asset,
            embeddable: info.embeddable(),
            info,
        })
    }

    #[wasm_bindgen(js_name = newDocument)]
    pub fn new_document(&mut self) {
        self.replace(Presentation::new("제목 없는 프레젠테이션"), MemoryAssets::default());
    }

    /// `.sflow` 또는 SlideFlow 가 내보낸 `.html`. HTML 이면 true.
    #[wasm_bindgen(js_name = openDocument)]
    pub fn open_document(&mut self, name: &str, bytes: Vec<u8>) -> JsResult<bool> {
        let lower = name.to_lowercase();
        if lower.ends_with(".html") || lower.ends_with(".htm") {
            let text = String::from_utf8(bytes).map_err(|_| err("UTF-8 HTML 이 아닙니다"))?;
            let (doc, assets) = html_import::import(&text).map_err(err)?;
            self.replace(doc, assets);
            Ok(true)
        } else {
            let (doc, assets) = sflow::load(Cursor::new(bytes)).map_err(err)?;
            self.replace(doc, assets);
            Ok(false)
        }
    }

    /// 문서 JSON 열기 (samples/*.json). 에셋 없는 문서만.
    #[wasm_bindgen(js_name = openJson)]
    pub fn open_json(&mut self, text: &str) -> JsResult<()> {
        let doc = Presentation::from_json(text).map_err(err)?;
        self.replace(doc, MemoryAssets::default());
        Ok(())
    }

    /// `.sflow` 바이트. `mark_saved` 면 저장 상태로 표시한다 (자동 저장은 false).
    #[wasm_bindgen(js_name = saveDocument)]
    pub fn save_document(&mut self, mark_saved: bool) -> JsResult<Vec<u8>> {
        let mut buf = Cursor::new(Vec::new());
        sflow::save(&mut buf, self.editor.doc(), &self.assets).map_err(err)?;
        if mark_saved {
            self.editor.mark_saved();
        }
        Ok(buf.into_inner())
    }

    /// 복구본을 열고 저장 필요 상태로 둔다.
    #[wasm_bindgen(js_name = restoreRecovery)]
    pub fn restore_recovery(&mut self, bytes: Vec<u8>) -> JsResult<()> {
        let (doc, assets) = sflow::load(Cursor::new(bytes)).map_err(err)?;
        self.replace(doc, assets);
        self.editor.mutate_untracked(|_| ());
        Ok(())
    }

    /// 문서 제목 (복구본 안내용).
    pub fn title(&self) -> String {
        self.editor.doc().meta.title.clone()
    }

    /// 단일 HTML 내보내기. 품질이 0 이하면 원본 이미지 그대로.
    /// 웹에서는 PC 글꼴 파일을 읽을 수 없으므로 문서에 가져온 글꼴만 들어간다.
    #[wasm_bindgen(js_name = exportHtml)]
    pub fn export_html(&self, image_quality: f32) -> String {
        let doc = self.editor.doc();
        let opts = ExportOptions::default();
        if image_quality > 0.0 {
            render_deck(doc, &OptimizedImages::new(doc, &self.assets, image_quality), &opts)
        } else {
            render_deck(doc, &DataUriResolver(&self.assets), &opts)
        }
    }
}

/// 캔버스에 주입할 런타임 CSS (내보낸 HTML 과 동일 렌더링).
#[wasm_bindgen(js_name = runtimeCss)]
pub fn runtime_css() -> String {
    RUNTIME_CSS.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_save_open() {
        let mut s = Session::new();
        let bytes = s.save_document(true).unwrap();
        let before = s.get_document().unwrap();
        s.new_document();
        assert!(!s.open_document("deck.sflow", bytes).unwrap());
        assert_eq!(s.get_document().unwrap(), before);
    }

    #[test]
    fn export_reopens() {
        let mut s = Session::new();
        let html = s.export_html(85.0);
        assert!(s.open_document("deck.html", html.into_bytes()).unwrap());
        let doc: serde_json::Value = serde_json::from_str(&s.get_document().unwrap()).unwrap();
        assert!(!doc["slides"].as_array().unwrap().is_empty());
    }

    #[test]
    fn samples_open() {
        for text in [
            include_str!("../../../samples/demo.json"),
            include_str!("../../../samples/showcase.json"),
            include_str!("../../../samples/effects-demo.json"),
        ] {
            Session::new().open_json(text).unwrap();
        }
    }
}
