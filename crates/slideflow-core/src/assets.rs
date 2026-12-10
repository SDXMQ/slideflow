//! 에셋 바이트 저장소. 문서(`Presentation::assets`)는 메타데이터만 갖고,
//! 실제 바이트는 `.sflow` ZIP 의 `assets/` 또는 메모리에 둔다.

use std::collections::BTreeMap;

pub trait AssetStore {
    /// ZIP 내부 경로(`Asset::path`)로 바이트 조회.
    fn get(&self, path: &str) -> Option<&[u8]>;
}

/// 메모리 에셋 저장소 (경로 → 바이트).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct MemoryAssets(pub BTreeMap<String, Vec<u8>>);

impl MemoryAssets {
    pub fn insert(&mut self, path: impl Into<String>, bytes: Vec<u8>) {
        self.0.insert(path.into(), bytes);
    }
    pub fn len(&self) -> usize {
        self.0.len()
    }
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl AssetStore for MemoryAssets {
    fn get(&self, path: &str) -> Option<&[u8]> {
        self.0.get(path).map(Vec::as_slice)
    }
}

/// 에셋 바이트를 저장소에 넣고 문서에 메타데이터를 등록한다 (삽입 탭: 그림·비디오·오디오).
/// 같은 내용(해시·종류)이 이미 있으면 기존 에셋을 돌려준다.
pub fn register_asset(
    doc: &mut crate::model::Presentation,
    store: &mut MemoryAssets,
    kind: crate::model::AssetKind,
    mime: &str,
    bytes: Vec<u8>,
    size: Option<(u32, u32)>,
) -> crate::model::Asset {
    let hash = content_hash(&bytes);
    if let Some(a) = doc.assets.iter().find(|a| a.hash == hash && a.kind == kind)
        && store.get(&a.path).is_some()
    {
        return a.clone();
    }
    let id = doc.next_id("a");
    let path = format!("assets/{id}.{}", extension_for(mime));
    store.insert(path.clone(), bytes);
    let asset = crate::model::Asset {
        id,
        kind,
        path,
        mime: mime.to_string(),
        hash,
        width: size.map(|s| s.0),
        height: size.map(|s| s.1),
    };
    doc.assets.push(asset.clone());
    asset
}

/// 중복 판별용 내용 해시 (FNV-1a 64, 16진수). 보안용이 아니다.
pub fn content_hash(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// MIME 형식 → 파일 확장자 (ZIP 내부 경로용, 영숫자만).
pub fn extension_for(mime: &str) -> String {
    let known = match mime {
        "image/jpeg" => "jpg",
        "image/svg+xml" => "svg",
        "audio/mpeg" => "mp3",
        "audio/x-wav" | "audio/wav" => "wav",
        "video/quicktime" => "mov",
        "model/gltf-binary" => "glb",
        _ => "",
    };
    if !known.is_empty() {
        return known.into();
    }
    let sub: String = mime
        .split('/')
        .nth(1)
        .unwrap_or("")
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    if sub.is_empty() { "bin".into() } else { sub.to_ascii_lowercase() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{AssetKind, Presentation};

    #[test]
    fn register_asset_dedupes_and_stores_bytes() {
        let mut doc = Presentation::new("t");
        let mut store = MemoryAssets::default();
        let a = register_asset(&mut doc, &mut store, AssetKind::Image, "image/png", vec![1, 2, 3], Some((4, 3)));
        assert!(a.path.starts_with("assets/") && a.path.ends_with(".png"));
        assert_eq!(store.get(&a.path), Some(&[1u8, 2, 3][..]));
        assert_eq!((a.width, a.height), (Some(4), Some(3)));
        let b = register_asset(&mut doc, &mut store, AssetKind::Image, "image/png", vec![1, 2, 3], None);
        assert_eq!(a.id, b.id);
        assert_eq!(doc.assets.len(), 1);
        let c = register_asset(&mut doc, &mut store, AssetKind::Audio, "audio/mpeg", vec![9], None);
        assert!(c.path.ends_with(".mp3"));
        assert_eq!(doc.assets.len(), 2);
    }

    #[test]
    fn extension_is_sanitized() {
        assert_eq!(extension_for("image/jpeg"), "jpg");
        assert_eq!(extension_for("video/mp4"), "mp4");
        assert_eq!(extension_for("image/../../x"), "bin");
        assert_eq!(extension_for(""), "bin");
    }
}
