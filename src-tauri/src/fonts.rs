//! 글꼴: 이 PC 에 설치된 글꼴 목록, 글꼴 파일 가져오기, 내보낼 때 넣을 PC 글꼴 파일 찾기.

use std::path::PathBuf;
use std::sync::OnceLock;

use serde::Serialize;
use slideflow_core::assets::register_asset;
use slideflow_core::export::html::SystemFontFile;
use slideflow_core::fonts::{FontInfo, font_info, font_info_read};
use slideflow_core::model::{Asset, AssetKind, FontSource, Presentation};
use tauri::State;

use crate::AppState;
use crate::file_commands::lock;

type IpcResult<T> = Result<T, String>;

/// PC 글꼴 파일 하나.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFont {
    #[serde(flatten)]
    pub info: FontInfo,
    pub embeddable: bool,
    #[serde(skip)]
    pub path: PathBuf,
}

fn font_dirs() -> Vec<PathBuf> {
    let mut dirs = vec![];
    if let Some(win) = std::env::var_os("WINDIR") {
        dirs.push(PathBuf::from(win).join("Fonts"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local).join("Microsoft").join("Windows").join("Fonts"));
    }
    dirs
}

/// 설치된 글꼴 (처음 한 번 읽고 기억한다). 글꼴마다 이름·OS/2 표만 읽는다.
pub fn system_fonts() -> &'static [SystemFont] {
    static LIST: OnceLock<Vec<SystemFont>> = OnceLock::new();
    LIST.get_or_init(|| {
        let mut out = vec![];
        for dir in font_dirs() {
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            for e in entries.flatten() {
                let path = e.path();
                let ext = path.extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
                if !matches!(ext.as_str(), "ttf" | "otf" | "ttc") {
                    continue;
                }
                let Ok(mut f) = std::fs::File::open(&path) else { continue };
                if let Some(info) = font_info_read(&mut f) {
                    out.push(SystemFont {
                        embeddable: info.embeddable(),
                        info,
                        path,
                    });
                }
            }
        }
        out.sort_by(|a, b| a.info.family.cmp(&b.info.family).then(a.info.weight.cmp(&b.info.weight)));
        out
    })
}

/// 글꼴 창·글꼴 목록용: 설치된 글꼴 파일 (패밀리별로 굵기·기울임이 여러 개일 수 있다).
#[tauri::command]
pub async fn list_system_fonts() -> Vec<SystemFont> {
    tauri::async_runtime::spawn_blocking(|| system_fonts().to_vec())
        .await
        .unwrap_or_default()
}

/// 가져온 글꼴 파일 결과.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFont {
    pub asset: Asset,
    pub info: FontInfo,
    pub embeddable: bool,
}

/// TTF/OTF 가져오기: 글꼴인지 확인하고 문서 에셋(Font)으로 등록. 문서 글꼴 목록은 UI 가 SetFonts 로 바꾼다.
#[tauri::command]
pub fn import_font(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> IpcResult<ImportedFont> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("글꼴 본문은 바이트여야 함".into());
    };
    let info = font_info(bytes).ok_or("TTF·OTF 글꼴 파일이 아닙니다")?;
    let mime = if bytes.starts_with(b"OTTO") { "font/otf" } else { "font/ttf" };
    let mut ed = lock(&state.editor)?;
    let mut assets = lock(&state.assets)?;
    let asset = ed.mutate_untracked(|doc| register_asset(doc, &mut assets, AssetKind::Font, mime, bytes.clone(), None));
    Ok(ImportedFont {
        asset,
        embeddable: info.embeddable(),
        info,
    })
}

/// 문서가 쓰는 PC 글꼴의 파일 (내보내기에 넣는다). 임베딩 금지 글꼴은 core 가 거른다.
pub fn system_font_files(doc: &Presentation) -> Vec<SystemFontFile> {
    let wanted: Vec<&str> = doc
        .fonts
        .iter()
        .filter(|f| f.source == FontSource::System)
        .map(|f| f.family.as_str())
        .collect();
    if wanted.is_empty() {
        return vec![];
    }
    system_fonts()
        .iter()
        .filter_map(|s| {
            let family = wanted.iter().find(|w| **w == s.info.family_en || **w == s.info.family)?;
            let bytes = std::fs::read(&s.path).ok()?;
            Some(SystemFontFile {
                family: family.to_string(),
                weight: s.info.weight,
                italic: s.info.italic,
                bytes,
            })
        })
        .collect()
}
