//! 그림 내보내기 (PDF·PNG·JPG)와 인쇄.
//!
//! 슬라이드 그림은 UI 가 화면과 같은 렌더러로 만들어 raw 본문으로 보낸다 (그림 바이트를 이어 붙임).
//! 경로처럼 한글이 들어갈 수 있는 값은 `x-sf-meta` 헤더에 퍼센트 인코딩한 JSON 으로 받는다.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use slideflow_core::export::pdf;

type IpcResult<T> = Result<T, String>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Meta {
    /// 대화 상자에서 고른 경로
    path: String,
    /// 이어 붙인 그림마다의 바이트 수
    sizes: Vec<usize>,
    #[serde(default)]
    title: String,
    /// 문서 크기 (px). PDF 쪽 비율
    #[serde(default)]
    width: f32,
    #[serde(default)]
    height: f32,
    /// 그림 내보내기: 그림마다 슬라이드 번호 (파일 이름에 쓴다)
    #[serde(default)]
    numbers: Vec<usize>,
    /// 그림 내보내기: 경로 이름의 폴더를 만들어 그 안에 슬라이드마다 저장
    #[serde(default)]
    folder: bool,
}

/// `%XX` 를 풀어 UTF-8 문자열로 (encodeURIComponent 의 반대)
fn percent_decode(s: &str) -> IpcResult<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = b
                .get(i + 1..i + 3)
                .and_then(|h| std::str::from_utf8(h).ok())
                .and_then(|h| u8::from_str_radix(h, 16).ok());
            let Some(v) = hex else {
                return Err("잘못된 인코딩".into());
            };
            out.push(v);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "잘못된 인코딩".into())
}

/// raw 본문과 메타 헤더를 읽어 소유 바이트 목록으로 나눈다
fn read_owned(request: &tauri::ipc::Request<'_>) -> IpcResult<(Meta, Vec<Vec<u8>>)> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("본문은 바이트여야 함".into());
    };
    let header = request
        .headers()
        .get("x-sf-meta")
        .and_then(|v| v.to_str().ok())
        .ok_or("x-sf-meta 없음")?;
    let meta: Meta = serde_json::from_str(&percent_decode(header)?).map_err(|e| e.to_string())?;
    if meta.sizes.is_empty() || meta.sizes.iter().sum::<usize>() != bytes.len() {
        return Err("그림 크기가 본문과 맞지 않음".into());
    }
    let mut parts = Vec::with_capacity(meta.sizes.len());
    let mut at = 0;
    for &n in &meta.sizes {
        parts.push(bytes[at..at + n].to_vec());
        at += n;
    }
    Ok((meta, parts))
}

fn ext(p: &Path) -> Option<String> {
    p.extension().map(|e| e.to_string_lossy().to_lowercase())
}

/// PDF 내보내기: 슬라이드마다 JPEG 한 장 = 한 쪽. 저장한 경로를 돌려준다.
#[tauri::command]
pub async fn export_pdf(request: tauri::ipc::Request<'_>) -> IpcResult<String> {
    let (meta, pages) = read_owned(&request)?;
    drop(request);
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
        let mut target = PathBuf::from(&meta.path);
        if ext(&target).as_deref() != Some("pdf") {
            target.set_extension("pdf");
        }
        let (w, h) = pdf::page_size_pt(meta.width, meta.height);
        let refs: Vec<&[u8]> = pages.iter().map(Vec::as_slice).collect();
        let bytes = pdf::jpeg_pdf(&refs, w, h, &meta.title).map_err(|e| e.to_string())?;
        std::fs::write(&target, bytes).map_err(|e| format!("내보내기 실패: {e}"))?;
        Ok(target.display().to_string())
    })
    .await
    .map_err(|e| format!("PDF 내보내기 작업 실패: {e}"))?
}

/// 그림 내보내기 (PNG·JPG). 한 장이면 고른 경로에, `folder` 면 경로 이름의 폴더에
/// `슬라이드1.png` 처럼 저장한다 (PowerPoint 와 같게). 저장한 파일이나 폴더 경로를 돌려준다.
#[tauri::command]
pub async fn export_images(request: tauri::ipc::Request<'_>) -> IpcResult<String> {
    let (meta, images) = read_owned(&request)?;
    drop(request);
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
        let chosen = PathBuf::from(&meta.path);
        let kind = match ext(&chosen).as_deref() {
            Some("jpg" | "jpeg") => "jpg",
            Some("png") => "png",
            _ => return Err("PNG 나 JPG 로만 내보낼 수 있음".into()),
        };
        if !meta.folder {
            if images.len() != 1 {
                return Err("한 장만 저장할 수 있음".into());
            }
            std::fs::write(&chosen, &images[0]).map_err(|e| format!("내보내기 실패: {e}"))?;
            return Ok(chosen.display().to_string());
        }
        let dir = chosen.with_extension("");
        std::fs::create_dir_all(&dir).map_err(|e| format!("폴더를 만들 수 없음: {e}"))?;
        for (i, img) in images.iter().enumerate() {
            let n = meta.numbers.get(i).copied().unwrap_or(i + 1);
            std::fs::write(dir.join(format!("슬라이드{n}.{kind}")), img).map_err(|e| format!("내보내기 실패: {e}"))?;
        }
        Ok(dir.display().to_string())
    })
    .await
    .map_err(|e| format!("그림 내보내기 작업 실패: {e}"))?
}

/// 지금 창을 인쇄한다 (OS 인쇄 대화 상자). 무엇을 찍을지는 UI 가 인쇄용 CSS 로 정한다.
#[tauri::command]
pub fn print_page(webview: tauri::Webview) -> IpcResult<()> {
    webview.print().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn decodes_percent() {
        assert_eq!(percent_decode("C%3A%5C%EB%B0%9C%ED%91%9C.pdf").unwrap(), "C:\\발표.pdf");
        assert_eq!(percent_decode("abc").unwrap(), "abc");
        assert!(percent_decode("%E").is_err());
        assert!(percent_decode("%FF").is_err());
    }
}
