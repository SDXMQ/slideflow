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
