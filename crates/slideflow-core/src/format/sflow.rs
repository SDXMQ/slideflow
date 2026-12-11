//! `.sflow` 프로젝트 파일 = ZIP(`document.json` + `assets/...`). 무손실 작업 원본.

use std::io::{Read, Seek, Write};

use zip::write::SimpleFileOptions;

use crate::assets::{AssetStore, MemoryAssets};
use crate::model::Presentation;
use crate::{Error, Result};

pub const EXTENSION: &str = "sflow";
pub const DOCUMENT_ENTRY: &str = "document.json";
const MIMETYPE_ENTRY: &str = "mimetype";
pub const MIMETYPE: &str = "application/vnd.slideflow+zip";
/// 한 항목·전체 압축 해제 크기 한도. ZIP 헤더의 크기는 믿지 않고 실제로 읽은 만큼 센다.
const MAX_DOCUMENT_BYTES: u64 = 64 * 1024 * 1024;
const MAX_ASSET_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// 문서와 문서가 참조하는 에셋을 ZIP 으로 저장.
pub fn save<W: Write + Seek>(writer: W, doc: &Presentation, assets: &dyn AssetStore) -> Result<()> {
    let mut zip = zip::ZipWriter::new(writer);
    let stored = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.start_file(MIMETYPE_ENTRY, stored)?;
    zip.write_all(MIMETYPE.as_bytes())?;
    zip.start_file(DOCUMENT_ENTRY, deflated)?;
    zip.write_all(doc.to_json()?.as_bytes())?;
    for asset in &doc.assets {
        let bytes = assets.get(&asset.path).ok_or_else(|| Error::MissingAsset(asset.path.clone()))?;
        check_entry_path(&asset.path)?;
        // 이미 압축된 이미지/폰트는 Stored 로.
        zip.start_file(asset.path.as_str(), stored)?;
        zip.write_all(bytes)?;
    }
    zip.finish()?;
    Ok(())
}

/// ZIP 에서 문서와 에셋 로드.
pub fn load<R: Read + Seek>(reader: R) -> Result<(Presentation, MemoryAssets)> {
    let mut zip = zip::ZipArchive::new(reader)?;
    let json = {
        let mut f = zip
            .by_name(DOCUMENT_ENTRY)
            .map_err(|_| Error::Invalid("document.json 없음".into()))?;
        let mut s = String::new();
        (&mut f).take(MAX_DOCUMENT_BYTES + 1).read_to_string(&mut s)?;
        if s.len() as u64 > MAX_DOCUMENT_BYTES {
            return Err(Error::Invalid("document.json 이 너무 큼".into()));
        }
        s
    };
    let doc = Presentation::from_json(&json)?;
    let mut assets = MemoryAssets::default();
    let mut total = 0u64;
    for asset in &doc.assets {
        check_entry_path(&asset.path)?;
        let f = zip.by_name(&asset.path).map_err(|_| Error::MissingAsset(asset.path.clone()))?;
        let mut buf = Vec::with_capacity(f.size().min(16 * 1024 * 1024) as usize);
        f.take(MAX_ASSET_BYTES + 1).read_to_end(&mut buf)?;
        total += buf.len() as u64;
        if buf.len() as u64 > MAX_ASSET_BYTES || total > MAX_TOTAL_BYTES {
            return Err(Error::Invalid(format!("에셋이 너무 큼: {}", asset.path)));
        }
        assets.insert(asset.path.clone(), buf);
    }
    Ok((doc, assets))
}

/// 에셋 경로는 `assets/` 아래 상대 경로만 허용 (zip-slip 방지).
fn check_entry_path(path: &str) -> Result<()> {
    let ok =
        path.starts_with("assets/") && !path.contains("..") && !path.contains('\\') && !path.contains(':') && path.len() > "assets/".len();
    if ok {
        Ok(())
    } else {
        Err(Error::Invalid(format!("잘못된 에셋 경로: {path}")))
    }
}
