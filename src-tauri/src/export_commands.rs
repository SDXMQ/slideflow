//! 그림 내보내기 (PDF·PNG·JPG)와 인쇄.
//!
//! 슬라이드 그림은 UI 가 화면과 같은 렌더러로 만들어 raw 본문으로 보낸다 (그림 바이트를 이어 붙임).
//! 경로처럼 한글이 들어갈 수 있는 값은 `x-sf-meta` 헤더에 퍼센트 인코딩한 JSON 으로 받는다.

use serde::Deserialize;
use slideflow_core::export::pdf;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

use crate::AppState;
use crate::file_commands::{ext, lock, sanitize_filename, with_ext};

type IpcResult<T> = Result<T, String>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Meta {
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
    /// GIF 내보내기: 프레임 지연 (ms)
    #[serde(default)]
    delay_ms: u32,
    /// GIF 내보내기: 무한 반복 여부
    #[serde(default)]
    loop_forever: bool,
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

/// Rust 측 저장 대화상자로 PDF 경로를 고르고 `pending_export` 에 기록한다. 선택했으면 true.
#[tauri::command]
pub async fn pick_export_pdf(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<bool> {
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_parent(&window)
            .set_file_name(format!("{title}.pdf"))
            .add_filter("PDF", &["pdf"])
            .blocking_save_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("저장 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(false);
    };
    lock(&state.file)?.pending_export = Some(with_ext(p, "pdf"));
    Ok(true)
}

/// Rust 측 저장 대화상자로 그림(PNG·JPG) 경로를 고르고 `pending_export` 에 기록한다. 선택했으면 true.
#[tauri::command]
pub async fn pick_export_images(
    app: tauri::AppHandle,
    window: tauri::Window,
    state: State<'_, AppState>,
    kind: String,
    single: bool,
    slide_number: Option<usize>,
) -> IpcResult<bool> {
    let norm_kind = match kind.as_str() {
        "png" => "png",
        "jpg" | "jpeg" => "jpg",
        other => return Err(format!("지원하지 않는 그림 형식: {other}")),
    };
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let default_name = if single {
        format!("{title}-{}.{norm_kind}", slide_number.unwrap_or(1))
    } else {
        format!("{title}.{norm_kind}")
    };
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut dlg = app.dialog().file().set_parent(&window).set_file_name(default_name);
        dlg = if norm_kind == "png" {
            dlg.add_filter("PNG 그림", &["png"])
        } else {
            dlg.add_filter("JPEG 그림", &["jpg", "jpeg"])
        };
        dlg.blocking_save_file().and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("저장 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(false);
    };
    let target = match (norm_kind, ext(&p).as_deref()) {
        ("png", Some("png")) => p,
        ("jpg", Some("jpg" | "jpeg")) => p,
        _ => p.with_extension(norm_kind),
    };
    lock(&state.file)?.pending_export = Some(target);
    Ok(true)
}

/// PDF 내보내기: 슬라이드마다 JPEG 한 장 = 한 쪽. 저장한 경로를 돌려준다.
#[tauri::command]
pub async fn export_pdf(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> IpcResult<String> {
    let target = lock(&state.file)?.pending_export.take().ok_or("저장 경로가 선택되지 않았습니다")?;
    let (meta, pages) = read_owned(&request)?;
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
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
/// `슬라이드1.png` 처럼 저장한다. 저장한 파일이나 폴더 경로를 돌려준다.
#[tauri::command]
pub async fn export_images(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> IpcResult<String> {
    let chosen = lock(&state.file)?.pending_export.take().ok_or("저장 경로가 선택되지 않았습니다")?;
    let (meta, images) = read_owned(&request)?;
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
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

/// Rust 측 저장 대화상자로 GIF 경로를 고르고 `pending_export` 에 기록한다. 선택했으면 true.
#[tauri::command]
pub async fn pick_export_gif(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<bool> {
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_parent(&window)
            .set_file_name(format!("{title}.gif"))
            .add_filter("GIF 애니메이션", &["gif"])
            .blocking_save_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("저장 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(false);
    };
    lock(&state.file)?.pending_export = Some(with_ext(p, "gif"));
    Ok(true)
}

/// 애니메이션 GIF 내보내기: PNG 프레임 묶음을 받아 GIF 파일로 인코딩·저장한다.
#[tauri::command]
pub async fn export_gif(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> IpcResult<String> {
    let target = lock(&state.file)?.pending_export.take().ok_or("저장 경로가 선택되지 않았습니다")?;
    let (meta, pages) = read_owned(&request)?;
    let delay_ms = if meta.delay_ms >= 20 { meta.delay_ms } else { 1500 };
    let loop_forever = meta.loop_forever;
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
        let refs: Vec<&[u8]> = pages.iter().map(Vec::as_slice).collect();
        let bytes = slideflow_core::export::gif::encode_gif(&refs, delay_ms, loop_forever).map_err(|e| e.to_string())?;
        std::fs::write(&target, bytes).map_err(|e| format!("GIF 내보내기 실패: {e}"))?;
        Ok(target.display().to_string())
    })
    .await
    .map_err(|e| format!("GIF 내보내기 작업 실패: {e}"))?
}

/// Rust 측 저장 대화상자로 WebM 비디오 경로를 고르고 `pending_export` 에 기록한다. 선택했으면 true.
#[tauri::command]
pub async fn pick_export_video(app: tauri::AppHandle, window: tauri::Window, state: State<'_, AppState>) -> IpcResult<bool> {
    let title = sanitize_filename(&lock(&state.editor)?.doc().meta.title);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_parent(&window)
            .set_file_name(format!("{title}.webm"))
            .add_filter("WebM 비디오", &["webm"])
            .blocking_save_file()
            .and_then(|fp| fp.into_path().ok())
    })
    .await
    .map_err(|e| format!("저장 대화상자 실패: {e}"))?;
    let Some(p) = picked else {
        return Ok(false);
    };
    lock(&state.file)?.pending_export = Some(with_ext(p, "webm"));
    Ok(true)
}

/// WebM 비디오 내보내기: 프런트가 인코딩한 raw WebM 바이트를 파일로 저장한다.
#[tauri::command]
pub async fn export_video(state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> IpcResult<String> {
    let target = lock(&state.file)?.pending_export.take().ok_or("저장 경로가 선택되지 않았습니다")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("비디오 본문은 바이트여야 함".into());
    };
    if bytes.is_empty() {
        return Err("빈 비디오 데이터".into());
    }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || -> IpcResult<String> {
        std::fs::write(&target, bytes).map_err(|e| format!("비디오 내보내기 실패: {e}"))?;
        Ok(target.display().to_string())
    })
    .await
    .map_err(|e| format!("비디오 내보내기 작업 실패: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::{Meta, percent_decode, sanitize_filename};

    #[test]
    fn decodes_percent() {
        assert_eq!(percent_decode("C%3A%5C%EB%B0%9C%ED%91%9C.pdf").unwrap(), "C:\\발표.pdf");
        assert_eq!(percent_decode("abc").unwrap(), "abc");
        assert!(percent_decode("%E").is_err());
        assert!(percent_decode("%FF").is_err());
    }

    #[test]
    fn parses_meta_without_path() {
        let meta: Meta =
            serde_json::from_str(r#"{"sizes":[10,20],"title":"데모","width":1920,"height":1080,"numbers":[1,2],"folder":true}"#).unwrap();
        assert_eq!(meta.sizes, vec![10, 20]);
        assert!(meta.folder);
    }

    #[test]
    fn sanitizes_filenames() {
        assert_eq!(sanitize_filename("a<b>c:d/e\\f|g?h*i"), "a_b_c_d_e_f_g_h_i");
        assert_eq!(sanitize_filename("...  "), "프레젠테이션");
    }
}
