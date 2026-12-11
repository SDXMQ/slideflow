//! 단일 HTML 내보내기용 이미지 최적화 (DESIGN §6).
//!
//! 이미지 에셋마다 문서에서 가장 크게 쓰이는 표시 크기의 2배(스테이지 기준)를 넘지 않게 줄이고,
//! 손실 WebP 로 다시 압축해 data URI 로 넣는다. 투명도는 유지된다.
//! 디코드할 수 없거나(SVG 등) 애니메이션 GIF 이거나 다시 압축해도 작아지지 않으면 원본을 그대로 쓴다.

use std::collections::BTreeMap;

use base64::Engine;
use image::GenericImageView;

use super::html::AssetResolver;
use crate::assets::AssetStore;
use crate::model::{Asset, AssetKind, Background, Content, Id, Presentation};

/// 표시 크기 대비 최대 배율.
const MAX_SCALE: f32 = 2.0;

/// 최적화된 data URI 를 미리 만들어 두는 리졸버. 이미지가 아닌 에셋은 원본 data URI.
pub struct OptimizedImages<'a> {
    store: &'a dyn AssetStore,
    urls: BTreeMap<Id, String>,
}

impl<'a> OptimizedImages<'a> {
    /// `quality` 는 0..=100 (DESIGN 기본 85).
    pub fn new(doc: &Presentation, store: &'a dyn AssetStore, quality: f32) -> Self {
        let boxes = display_boxes(doc);
        let mut urls = BTreeMap::new();
        for asset in &doc.assets {
            if asset.kind != AssetKind::Image {
                continue;
            }
            let Some(bytes) = store.get(&asset.path) else { continue };
            let target = boxes.get(&asset.id).copied();
            if let Some((mime, out)) = optimize(bytes, &asset.mime, target, quality) {
                urls.insert(asset.id.clone(), data_uri(mime, &out));
            }
        }
        Self { store, urls }
    }
}

impl AssetResolver for OptimizedImages<'_> {
    fn url(&self, asset: &Asset) -> Option<String> {
        if let Some(u) = self.urls.get(&asset.id) {
            return Some(u.clone());
        }
        let bytes = self.store.get(&asset.path)?;
        Some(data_uri(&asset.mime, bytes))
    }
    fn bytes(&self, asset: &Asset) -> Option<&[u8]> {
        self.store.get(&asset.path)
    }
}

fn data_uri(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// 에셋 id → 문서에서 가장 크게 쓰이는 표시 크기 (스테이지 px, 가로·세로 각각 최대값).
fn display_boxes(doc: &Presentation) -> BTreeMap<Id, (f32, f32)> {
    let mut out: BTreeMap<Id, (f32, f32)> = BTreeMap::new();
    let mut add = |id: &Id, w: f32, h: f32| {
        let e = out.entry(id.clone()).or_insert((0.0, 0.0));
        e.0 = e.0.max(w.abs());
        e.1 = e.1.max(h.abs());
    };
    let stage = (doc.meta.size.width as f32, doc.meta.size.height as f32);
    if let Background::Image { asset_id } = &doc.theme.background {
        add(asset_id, stage.0, stage.1);
    }
    for s in &doc.slides {
        if let Some(Background::Image { asset_id }) = &s.background {
            add(asset_id, stage.0, stage.1);
        }
        for el in &s.elements {
            if let Content::Image { asset_id, .. } = &el.content {
                add(asset_id, el.frame.w, el.frame.h);
            }
        }
    }
    out
}

/// 줄이고 다시 압축 (MIME, 바이트). 원본보다 커지거나 처리할 수 없으면 None.
fn optimize(bytes: &[u8], mime: &str, target: Option<(f32, f32)>, quality: f32) -> Option<(&'static str, Vec<u8>)> {
    if mime == "image/gif" || mime == "image/svg+xml" {
        return None; // 애니메이션·벡터는 그대로
    }
    let img = image::load_from_memory(bytes).ok()?;
    let (w, h) = img.dimensions();
    let img = match target {
        Some((tw, th)) if tw > 0.0 && th > 0.0 => {
            let (mw, mh) = (tw * MAX_SCALE, th * MAX_SCALE);
            // object-fit: cover 로 잘려 보여도 선명하게: 두 축 중 더 큰 배율을 쓴다
            let scale = (mw / w as f32).max(mh / h as f32);
            if scale < 1.0 {
                let nw = ((w as f32 * scale).round() as u32).max(1);
                let nh = ((h as f32 * scale).round() as u32).max(1);
                img.resize_exact(nw, nh, image::imageops::FilterType::Lanczos3)
            } else {
                img
            }
        }
        _ => img,
    };
    let (out_mime, out) = encode(&img, quality)?;
    (out.len() < bytes.len()).then_some((out_mime, out))
}

/// 손실 WebP (libwebp).
#[cfg(feature = "webp")]
fn encode(img: &image::DynamicImage, quality: f32) -> Option<(&'static str, Vec<u8>)> {
    let rgba = img.to_rgba8();
    let encoded = webp::Encoder::from_rgba(rgba.as_raw(), rgba.width(), rgba.height()).encode(quality.clamp(0.0, 100.0));
    Some(("image/webp", encoded.to_vec()))
}

/// libwebp 없는 빌드 (웹/wasm): 불투명하면 JPEG(품질 그대로), 투명하면 무손실 WebP.
#[cfg(not(feature = "webp"))]
fn encode(img: &image::DynamicImage, quality: f32) -> Option<(&'static str, Vec<u8>)> {
    use image::ImageEncoder;
    let rgba = img.to_rgba8();
    let mut out = Vec::new();
    if rgba.pixels().all(|p| p[3] == 255) {
        let rgb = img.to_rgb8();
        let q = quality.clamp(1.0, 100.0).round() as u8;
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, q)
            .write_image(rgb.as_raw(), rgb.width(), rgb.height(), image::ExtendedColorType::Rgb8)
            .ok()?;
        Some(("image/jpeg", out))
    } else {
        image::codecs::webp::WebPEncoder::new_lossless(&mut out)
            .write_image(rgba.as_raw(), rgba.width(), rgba.height(), image::ExtendedColorType::Rgba8)
            .ok()?;
        Some(("image/webp", out))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::assets::{MemoryAssets, register_asset};
    use crate::model::{Element, Frame, Style};

    fn png(w: u32, h: u32) -> Vec<u8> {
        let img = image::RgbaImage::from_fn(w, h, |x, y| {
            image::Rgba([(x % 256) as u8, (y % 256) as u8, 128, if x < 4 { 0 } else { 255 }])
        });
        let mut buf = std::io::Cursor::new(Vec::new());
        img.write_to(&mut buf, image::ImageFormat::Png).unwrap();
        buf.into_inner()
    }

    #[cfg(feature = "webp")]
    #[test]
    fn resizes_to_twice_display_size_and_encodes_webp() {
        let mut doc = Presentation::new("t");
        let mut store = MemoryAssets::default();
        let a = register_asset(
            &mut doc,
            &mut store,
            AssetKind::Image,
            "image/png",
            png(1600, 800),
            Some((1600, 800)),
        );
        doc.slides[0].elements.push(Element {
            id: "e1".into(),
            frame: Frame {
                x: 0.0,
                y: 0.0,
                w: 200.0,
                h: 100.0,
                rotation: 0.0,
            },
            style: Style::default(),
            effects: vec![],
            animations: vec![],
            content: Content::Image {
                asset_id: a.id.clone(),
                alt: String::new(),
            },
            interactions: vec![],
            start_hidden: false,
            anchor: None,
        });

        let r = OptimizedImages::new(&doc, &store, 85.0);
        let url = r.url(&a).unwrap();
        assert!(url.starts_with("data:image/webp;base64,"));
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&url["data:image/webp;base64,".len()..])
            .unwrap();
        let back = image::load_from_memory(&bytes).unwrap();
        assert_eq!(back.dimensions(), (400, 200));
        // 투명도 유지
        assert!(back.to_rgba8().get_pixel(0, 0)[3] < 32);
    }

    /// libwebp 없는 빌드 (웹 데모): 불투명 그림은 JPEG, 투명 그림은 무손실 WebP.
    #[cfg(not(feature = "webp"))]
    #[test]
    fn falls_back_to_pure_rust_encoders() {
        let opaque = image::RgbImage::from_fn(1600, 800, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 90]));
        let mut buf = std::io::Cursor::new(Vec::new());
        opaque.write_to(&mut buf, image::ImageFormat::Png).unwrap();
        let (mime, out) = optimize(&buf.into_inner(), "image/png", Some((200.0, 100.0)), 85.0).unwrap();
        assert_eq!(mime, "image/jpeg");
        assert_eq!(image::load_from_memory(&out).unwrap().dimensions(), (400, 200));

        let (mime, out) = optimize(&png(1600, 800), "image/png", Some((200.0, 100.0)), 85.0).unwrap();
        assert_eq!(mime, "image/webp");
        let back = image::load_from_memory(&out).unwrap();
        assert_eq!(back.dimensions(), (400, 200));
        assert!(back.to_rgba8().get_pixel(0, 0)[3] < 32);
    }

    #[test]
    fn keeps_original_when_not_decodable() {
        let mut doc = Presentation::new("t");
        let mut store = MemoryAssets::default();
        let svg = b"<svg xmlns='http://www.w3.org/2000/svg'/>".to_vec();
        let a = register_asset(&mut doc, &mut store, AssetKind::Image, "image/svg+xml", svg, None);
        let r = OptimizedImages::new(&doc, &store, 85.0);
        assert!(r.url(&a).unwrap().starts_with("data:image/svg+xml;base64,"));
    }
}
