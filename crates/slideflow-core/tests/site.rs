//! 폴더형 웹사이트(zip) 내보내기.

use std::io::{Cursor, Read};

use slideflow_core::export::html::ExportOptions;
use slideflow_core::export::site::{render_site, write_zip};
use slideflow_core::model::*;
use slideflow_core::{Command, MemoryAssets, sample};

fn deck_with_image() -> (Presentation, MemoryAssets) {
    let mut doc = sample::demo();
    doc.assets.push(Asset {
        id: "a1".into(),
        kind: AssetKind::Image,
        path: "assets/a1.png".into(),
        mime: "image/png".into(),
        hash: String::new(),
        width: Some(10),
        height: Some(10),
    });
    // 쓰이지 않는 에셋은 zip 에 넣지 않는다.
    doc.assets.push(Asset {
        id: "a2".into(),
        kind: AssetKind::Image,
        path: "assets/a2.png".into(),
        mime: "image/png".into(),
        hash: String::new(),
        width: None,
        height: None,
    });
    let sid = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: sid,
        index: None,
        element: Element {
            lock_aspect: false,
            locked: false,
            web: Default::default(),
            id: String::new(),
            frame: Frame {
                x: 0.0,
                y: 0.0,
                w: 10.0,
                h: 10.0,
                rotation: 30.0,
            },
            style: Style::default(),
            effects: vec![],
            animations: vec![],
            content: Content::Image {
                asset_id: "a1".into(),
                alt: "로고".into(),
                crop: Default::default(),
                mask: None,
                decorative: false,
            },
            interactions: vec![],
            start_hidden: false,
            anchor: None,
            placeholder: None,
            name: None,
            hidden: false,
        },
    }
    .apply(&mut doc)
    .unwrap();
    let mut assets = MemoryAssets::default();
    assets.insert("assets/a1.png", vec![1, 2, 3]);
    assets.insert("assets/a2.png", vec![4, 5, 6]);
    (doc, assets)
}

#[test]
fn splits_html_css_js_and_assets() {
    let (doc, assets) = deck_with_image();
    let files = render_site(&doc, &assets, &ExportOptions::default());
    let names: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
    for n in [
        "index.html",
        "css/slideflow.css",
        "css/style.css",
        "js/slideflow.js",
        "assets/a1.png",
        "slideflow.json",
    ] {
        assert!(names.contains(&n), "{n} 없음: {names:?}");
    }
    assert!(!names.contains(&"assets/a2.png"), "안 쓰는 에셋: {names:?}");

    let get = |p: &str| String::from_utf8(files.iter().find(|f| f.path == p).unwrap().bytes.clone()).unwrap();
    let html = get("index.html");
    assert!(html.contains("<link rel=\"stylesheet\" href=\"css/style.css\">"));
    assert!(html.contains("<script src=\"js/slideflow.js\"></script>"));
    assert!(html.contains("src=\"assets/a1.png\""));
    assert!(!html.contains("data:image"));
    assert!(!html.contains("<style"));
    // 개체 여는 태그에 style 속성이 남지 않는다.
    for tag in html.split("<div class=\"sf-el ").skip(1) {
        let open = &tag[..tag.find('>').unwrap()];
        assert!(!open.contains(" style=\""), "{open}");
    }
    let css = get("css/style.css");
    assert!(css.contains("transform:rotate(30deg)"));
    assert!(css.contains(".sf-el[data-el-id=\""));
    let json: serde_json::Value = serde_json::from_str(&get("slideflow.json")).unwrap();
    assert_eq!(json["slides"].as_array().unwrap().len(), doc.slides.len());
}

#[test]
fn options_drop_runtime_and_source() {
    let (doc, assets) = deck_with_image();
    let opts = ExportOptions {
        include_runtime: false,
        embed_source: false,
        ..ExportOptions::default()
    };
    let files = render_site(&doc, &assets, &opts);
    assert!(files.iter().all(|f| !f.path.starts_with("js/") && f.path != "slideflow.json"));
    let html = String::from_utf8(files[0].bytes.clone()).unwrap();
    assert!(!html.contains("<script"));
}

#[test]
fn zip_round_trip() {
    let (doc, assets) = deck_with_image();
    let files = render_site(&doc, &assets, &ExportOptions::default());
    let buf = write_zip(&files, Cursor::new(Vec::new())).unwrap().into_inner();
    let mut z = zip::ZipArchive::new(Cursor::new(buf)).unwrap();
    assert_eq!(z.len(), files.len());
    let mut img = Vec::new();
    z.by_name("assets/a1.png").unwrap().read_to_end(&mut img).unwrap();
    assert_eq!(img, vec![1, 2, 3]);
}
