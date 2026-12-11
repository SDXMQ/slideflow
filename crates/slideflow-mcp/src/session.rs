//! 열린 문서 하나 (경로 + 편집기 + 에셋 바이트).

use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};

use slideflow_core::export::html::{self, DataUriResolver, ExportOptions};
use slideflow_core::format::sflow;
use slideflow_core::{Command, Editor, MemoryAssets, Presentation, import};

/// 도구 실행 오류 (AI 에게 그대로 보여 줄 문장).
pub type ToolResult<T> = Result<T, String>;

#[derive(Default)]
pub struct Session {
    open: Option<OpenDeck>,
}

pub(crate) struct OpenDeck {
    /// 열거나 마지막으로 저장한 경로 (새 문서면 저장할 때 정한 경로)
    pub path: Option<PathBuf>,
    pub editor: Editor,
    pub assets: MemoryAssets,
}

fn ext(path: &Path) -> String {
    path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase()
}

impl Session {
    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }

    pub fn doc(&self) -> ToolResult<&Presentation> {
        self.deck().map(|d| d.editor.doc())
    }

    pub(crate) fn deck(&self) -> ToolResult<&OpenDeck> {
        self.open
            .as_ref()
            .ok_or_else(|| "열린 문서가 없습니다. 먼저 open_deck 으로 파일을 열거나 새로 만드세요.".to_string())
    }

    pub(crate) fn deck_mut(&mut self) -> ToolResult<&mut OpenDeck> {
        self.open
            .as_mut()
            .ok_or_else(|| "열린 문서가 없습니다. 먼저 open_deck 으로 파일을 열거나 새로 만드세요.".to_string())
    }

    /// 저장하지 않은 변경이 있는지
    pub fn is_dirty(&self) -> bool {
        self.open.as_ref().is_some_and(|d| d.editor.is_dirty())
    }

    /// 파일 열기 (.sflow / .json / .html / .pptx)
    pub fn open(&mut self, path: &Path) -> ToolResult<()> {
        let ctx = |e: String| format!("{} 를 열 수 없습니다: {e}", path.display());
        let (doc, assets) = match ext(path).as_str() {
            "sflow" => {
                let f = File::open(path).map_err(|e| ctx(e.to_string()))?;
                sflow::load(BufReader::new(f)).map_err(|e| ctx(e.to_string()))?
            }
            "json" => {
                let s = std::fs::read_to_string(path).map_err(|e| ctx(e.to_string()))?;
                (
                    Presentation::from_json(&s).map_err(|e| ctx(e.to_string()))?,
                    MemoryAssets::default(),
                )
            }
            "html" | "htm" => {
                let s = std::fs::read_to_string(path).map_err(|e| ctx(e.to_string()))?;
                import::html::import(&s).map_err(|e| ctx(e.to_string()))?
            }
            "pptx" => {
                let b = std::fs::read(path).map_err(|e| ctx(e.to_string()))?;
                import::pptx::import(&b).map_err(|e| ctx(e.to_string()))?
            }
            other => return Err(format!("지원하지 않는 형식: .{other} (.sflow, .json, .html, .pptx 만)")),
        };
        // 내보낸 HTML 에서 열었으면 같은 경로에 .sflow 로 덮어쓰지 않도록 경로를 비워 둔다
        let keep_path = matches!(ext(path).as_str(), "sflow" | "json");
        self.open = Some(OpenDeck {
            path: keep_path.then(|| path.to_path_buf()),
            editor: Editor::new(doc),
            assets,
        });
        Ok(())
    }

    /// 새 문서 (아직 파일로 쓰지 않음)
    pub fn create(&mut self, doc: Presentation, path: Option<PathBuf>) {
        let mut editor = Editor::new(doc);
        // 새 문서는 저장 전까지 "바뀜" 으로 본다
        editor.mutate_untracked(|_| ());
        self.open = Some(OpenDeck {
            path,
            editor,
            assets: MemoryAssets::default(),
        });
    }

    pub fn apply(&mut self, cmd: Command) -> ToolResult<()> {
        self.deck_mut()?.editor.apply(cmd).map_err(|e| e.to_string())
    }

    /// 저장. `path` 가 없으면 열었던 경로에.
    pub fn save(&mut self, path: Option<&Path>) -> ToolResult<PathBuf> {
        let deck = self.deck_mut()?;
        let path = match path {
            Some(p) => p.to_path_buf(),
            None => deck
                .path
                .clone()
                .ok_or("저장할 경로가 없습니다. path 에 .sflow 경로를 주세요 (HTML 에서 연 문서는 새 경로가 필요합니다).")?,
        };
        let ctx = |e: String| format!("{} 에 저장할 수 없습니다: {e}", path.display());
        match ext(&path).as_str() {
            "sflow" => {
                // 다 쓴 뒤 바꿔 넣어, 쓰다 실패해도 원래 파일이 남게 한다
                let tmp = path.with_extension("sflow.tmp");
                let f = File::create(&tmp).map_err(|e| ctx(e.to_string()))?;
                if let Err(e) = sflow::save(f, deck.editor.doc(), &deck.assets) {
                    let _ = std::fs::remove_file(&tmp);
                    return Err(ctx(e.to_string()));
                }
                std::fs::rename(&tmp, &path).map_err(|e| ctx(e.to_string()))?;
            }
            "json" => {
                if !deck.editor.doc().assets.is_empty() {
                    return Err("그림·글꼴 같은 에셋이 있는 문서는 .json 에 담을 수 없습니다. .sflow 로 저장하세요.".into());
                }
                let json = deck.editor.doc().to_json().map_err(|e| ctx(e.to_string()))?;
                std::fs::write(&path, json).map_err(|e| ctx(e.to_string()))?;
            }
            other => return Err(format!("저장 형식은 .sflow 또는 .json 입니다 (받은 형식: .{other})")),
        }
        deck.path = Some(path.clone());
        deck.editor.mark_saved();
        Ok(path)
    }

    /// 단일 HTML 로 내보내기. 돌려주는 값: (경로, 바이트 수)
    pub fn export_html(&self, path: Option<&Path>, include_memos: bool) -> ToolResult<(PathBuf, usize)> {
        let deck = self.deck()?;
        let path = match path {
            Some(p) => p.to_path_buf(),
            None => deck
                .path
                .as_ref()
                .map(|p| p.with_extension("html"))
                .ok_or("내보낼 경로가 없습니다. path 에 .html 경로를 주세요.")?,
        };
        if !matches!(ext(&path).as_str(), "html" | "htm") {
            return Err("내보내기 경로는 .html 이어야 합니다".into());
        }
        if deck.path.as_deref() == Some(path.as_path()) {
            return Err("문서 파일과 같은 경로로는 내보낼 수 없습니다".into());
        }
        let opts = ExportOptions {
            include_memos,
            ..ExportOptions::default()
        };
        let out = html::render_deck(deck.editor.doc(), &DataUriResolver(&deck.assets), &opts);
        std::fs::write(&path, &out).map_err(|e| format!("{} 에 쓸 수 없습니다: {e}", path.display()))?;
        Ok((path, out.len()))
    }
}
