//! 내보낸 단일 HTML 에서 문서 복원 (왕복 편집).
//!
//! 내장된 `<script id="slideflow-source">` 의 JSON 으로 문서를 복원하고,
//! `data-asset-id` 가 붙은 `<img src="data:...">` 에서 에셋 바이트를 되찾는다.
//! 주의: 내보낼 때 최적화(리사이즈/WebP)된 이미지는 원본 해상도로 복구되지 않는다
//! (무손실 원본은 `.sflow`, DESIGN §5).

use base64::Engine as _;

use crate::assets::{AssetStore, MemoryAssets};
use crate::export::html::SOURCE_SCRIPT_ID;
use crate::model::{AssetKind, FontSource, Presentation};
use crate::{Error, Result};

/// HTML 에서 소스 JSON 문자열만 추출.
pub fn extract_source(html: &str) -> Option<&str> {
    // `<script` 까지 맞춘다: 노트·메모 본문에 `id="slideflow-source"` 글자가 있어도 오인하지 않도록.
    let marker = format!("<script id=\"{SOURCE_SCRIPT_ID}\"");
    let at = html.find(&marker)?;
    let start = at + html[at..].find('>')? + 1;
    let end = start + html[start..].find("</script>")?;
    Some(html[start..end].trim())
}

/// HTML 에서 문서와 에셋 복원.
pub fn import(html: &str) -> Result<(Presentation, MemoryAssets)> {
    let json = extract_source(html).ok_or_else(|| Error::Invalid("SlideFlow 소스가 내장된 HTML 이 아님".into()))?;
    let mut doc = Presentation::from_json(json)?;
    let mut assets = MemoryAssets::default();
    for asset in &doc.assets {
        if let Some(bytes) = find_asset_data(html, &asset.id) {
            assets.insert(asset.path.clone(), bytes);
        }
    }
    // 쓰이지 않던 에셋은 내보낸 HTML 에 바이트가 없다. 목록에 남겨 두면 `.sflow` 저장이
    // MissingAsset 으로 실패하므로 버린다 (쓰이는데 바이트가 없는 것은 그대로 두어 오류로 알린다).
    let unused: Vec<String> = {
        let mut probe = doc.clone();
        probe.assets.clear();
        let body = probe.to_json()?;
        doc.assets
            .iter()
            .filter(|a| a.kind != AssetKind::Font && assets.get(&a.path).is_none())
            .filter(|a| !body.contains(&format!("\"{}\"", a.id)))
            .map(|a| a.id.clone())
            .collect()
    };
    doc.assets.retain(|a| !unused.contains(&a.id));
    // 가져온 글꼴 파일은 서브셋으로만 들어 있어 원본을 되찾을 수 없다.
    // 이름은 남기고 PC 글꼴로 바꿔, 이 PC 에 같은 글꼴이 있으면 그대로 쓰게 한다.
    let lost: Vec<String> = doc
        .assets
        .iter()
        .filter(|a| a.kind == AssetKind::Font && assets.get(&a.path).is_none())
        .map(|a| a.id.clone())
        .collect();
    if !lost.is_empty() {
        doc.assets.retain(|a| !lost.contains(&a.id));
        for f in &mut doc.fonts {
            f.files.retain(|file| !lost.contains(&file.asset_id));
            if f.source == FontSource::File && f.files.is_empty() {
                f.source = FontSource::System;
            }
        }
    }
    Ok((doc, assets))
}

/// `data-asset-id="<id>"` 가 있는 태그의 `src="data:...;base64,..."` 디코드.
fn find_asset_data(html: &str, asset_id: &str) -> Option<Vec<u8>> {
    let needle = format!("data-asset-id=\"{}\"", crate::export::html::esc_attr(asset_id));
    let mut from = 0;
    while let Some(rel) = html[from..].find(&needle) {
        let at = from + rel;
        let tag_start = html[..at].rfind('<')?;
        let tag_end = at + html[at..].find('>')?;
        let tag = &html[tag_start..tag_end];
        if let Some(s) = tag.find("src=\"data:") {
            let v = &tag[s + 5..];
            let v = &v[..v.find('"')?];
            let b64 = &v[v.find(";base64,")? + 8..];
            if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                return Some(bytes);
            }
        }
        from = tag_end;
    }
    None
}
