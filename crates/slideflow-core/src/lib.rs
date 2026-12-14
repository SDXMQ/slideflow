//! SlideFlow 코어: 문서 모델, 커맨드/Undo, `.sflow` 저장·로드, HTML 내보내기·가져오기.
//! UI 와 독립적이며 Tauri 앱과 CLI 가 공유한다. 설계: docs/DESIGN.md

pub mod assets;
pub mod command;
pub mod components;
pub mod export;
pub mod finite;
pub mod fonts;
pub mod format;
pub mod import;
pub mod latex;
pub mod layout;
pub mod master;
pub mod model;
pub mod objects;
pub mod responsive;
pub mod sample;
pub mod shape_ops;
pub mod states;
pub mod tokens;

pub use assets::{AssetStore, MemoryAssets};
pub use command::{Command, Editor};
pub use model::Presentation;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("찾을 수 없음: {0}")]
    NotFound(String),
    #[error("잘못된 입력: {0}")]
    Invalid(String),
    #[error("지원하지 않는 스키마 버전: {0} (더 새로운 SlideFlow 에서 만든 파일)")]
    UnsupportedVersion(u32),
    #[error("에셋 없음: {0}")]
    MissingAsset(String),
    #[error("JSON 오류: {0}")]
    Json(#[from] serde_json::Error),
    #[error("ZIP 오류: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("입출력 오류: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, Error>;
