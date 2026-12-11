//! 도형 서식 창: 그림 채우기, 가로세로 비율 고정.

use slideflow_core::export::html::{DataUriResolver, ExportOptions, render_deck};
use slideflow_core::export::site::render_site;
use slideflow_core::model::*;
use slideflow_core::{Command, MemoryAssets, sample};

fn with_image() -> (Presentation, MemoryAssets, String) {
    let mut doc = sample::demo();
    doc.assets.push(Asset {
        id: "pic".into(),
        kind: AssetKind::Image,
        path: "assets/pic.png".into(),
        mime: "image/png".into(),
        hash: String::new(),
        width: Some(4),
        height: Some(4),
    });
    let mut store = MemoryAssets::default();
    store.insert("assets/pic.png", vec![137, 80, 78, 71, 1, 2, 3]);
    let shape = doc.slides[0]
        .elements
        .iter()
        .find(|e| matches!(e.content, Content::Shape { .. } | Content::Text(_)))
        .expect("샘플에 도형이나 텍스트 상자가 있어야 함")
        .id
        .clone();
    (doc, store, shape)
}

fn image_fill(doc: &Presentation, id: &str, fit: ImageFit) -> Command {
    let el = doc.slides[0].elements.iter().find(|e| e.id == id).unwrap();
    let mut style = el.style.clone();
    style.fill = Fill::Image {
        asset_id: "pic".into(),
        fit,
    };
    Command::SetStyle {
        element_id: id.into(),
        style,
    }
}

#[test]
fn image_fill_renders_and_exports() {
    let (mut doc, store, id) = with_image();
    let inv = image_fill(&doc, &id, ImageFit::Contain).apply(&mut doc).unwrap();

    let html = render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    let at = html.find("class=\"sf-fill-img\"").expect("그림 채우기 img");
    let tag = &html[at..at + html[at..].find('>').unwrap()];
    assert!(tag.contains("data-asset-id=\"pic\""));
    assert!(tag.contains("src=\"data:image/png;base64,"));
    assert!(tag.contains("object-fit:contain"));

    // zip: 이미지 파일이 assets/ 에 들어가고 img 가 그 경로를 가리킨다.
    let files = render_site(&doc, &store, &ExportOptions::default());
    assert!(files.iter().any(|f| f.path == "assets/pic.png"));
    let index = String::from_utf8(files.iter().find(|f| f.path == "index.html").unwrap().bytes.clone()).unwrap();
    assert!(index.contains("src=\"assets/pic.png\""));

    let json = serde_json::to_string(&doc).unwrap();
    assert!(
        json.contains("\"type\":\"image\",\"assetId\":\"pic\",\"fit\":\"contain\""),
        "{json}"
    );

    inv.apply(&mut doc).unwrap();
    assert!(!render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default()).contains("class=\"sf-fill-img\""));
}

#[test]
fn image_fill_needs_an_image_asset() {
    let (mut doc, _, id) = with_image();
    let mut cmd = image_fill(&doc, &id, ImageFit::Cover);
    if let Command::SetStyle { style, .. } = &mut cmd {
        style.fill = Fill::Image {
            asset_id: "missing".into(),
            fit: ImageFit::Cover,
        };
    }
    assert!(cmd.apply(&mut doc).is_err());
}

#[test]
fn lock_aspect_round_trip_and_undo() {
    let mut doc = sample::demo();
    let id = doc.slides[0].elements[0].id.clone();
    let inv = Command::SetLockAspect {
        element_id: id.clone(),
        lock: true,
    }
    .apply(&mut doc)
    .unwrap();
    let json = serde_json::to_string(&doc).unwrap();
    assert!(json.contains("\"lockAspect\":true"));
    let back: Presentation = serde_json::from_str(&json).unwrap();
    assert!(back.slides[0].elements[0].lock_aspect);
    inv.apply(&mut doc).unwrap();
    assert!(!serde_json::to_string(&doc).unwrap().contains("lockAspect"));
}
