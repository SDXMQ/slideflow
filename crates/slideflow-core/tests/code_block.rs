//! 코드 블록 (Content::Code): 직렬화, 검사, 내보내기, HTML 왕복.

use slideflow_core::export::html::{self, AssetResolver, ExportOptions};
use slideflow_core::model::*;
use slideflow_core::objects::CodeContent;
use slideflow_core::{Command, sample};

struct NoAssets;
impl AssetResolver for NoAssets {
    fn url(&self, _: &Asset) -> Option<String> {
        None
    }
}

fn code_el(id: &str, content: serde_json::Value) -> Element {
    serde_json::from_value(serde_json::json!({
        "id": id,
        "frame": { "x": 100, "y": 100, "w": 800, "h": 450 },
        "style": { "opacity": 1 },
        "effects": [],
        "animations": [],
        "content": content
    }))
    .unwrap()
}

#[test]
fn code_round_trips_with_defaults() {
    let el = code_el("c1", serde_json::json!({ "type": "code", "js": "console.log(1)" }));
    let Content::Code(c) = &el.content else {
        panic!("코드 블록 아님")
    };
    assert!(c.interactive, "입력 받기 기본값은 켬");
    assert!(c.libraries.is_empty());
    let json = serde_json::to_value(&el.content).unwrap();
    assert_eq!(
        json,
        serde_json::json!({ "type": "code", "html": "", "css": "", "js": "console.log(1)", "interactive": true })
    );
}

#[test]
fn insert_rejects_unknown_library_and_needs_reader_v2() {
    let mut doc = sample::demo();
    let sid = doc.slides[0].id.clone();
    let bad = code_el("c1", serde_json::json!({ "type": "code", "libraries": ["left-pad"] }));
    assert!(
        Command::InsertElement {
            slide_id: sid.clone(),
            element: bad,
            index: None
        }
        .apply(&mut doc)
        .is_err(),
        "목록에 없는 라이브러리는 거절"
    );
    assert_eq!(doc.required_reader_version(), 1);
    let ok = code_el(
        "c2",
        serde_json::json!({ "type": "code", "libraries": ["three"], "name": "회전 큐브" }),
    );
    Command::InsertElement {
        slide_id: sid,
        element: ok,
        index: None,
    }
    .apply(&mut doc)
    .unwrap();
    assert_eq!(doc.required_reader_version(), 2, "옛 버전은 코드 블록을 못 읽는다");
}

#[test]
fn set_content_edits_code_and_undoes() {
    let mut doc = sample::demo();
    let sid = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: sid,
        element: code_el("c1", serde_json::json!({ "type": "code" })),
        index: None,
    }
    .apply(&mut doc)
    .unwrap();
    let next = Content::Code(CodeContent {
        js: "document.body.textContent = 'hi'".into(),
        libraries: vec!["gsap".into()],
        ..CodeContent::default()
    });
    let inverse = Command::SetContent {
        element_id: "c1".into(),
        content: next.clone(),
    }
    .apply(&mut doc)
    .unwrap();
    let el = doc.slides[0].elements.iter().find(|e| e.id == "c1").unwrap();
    assert_eq!(el.content, next);
    inverse.apply(&mut doc).unwrap();
    let el = doc.slides[0].elements.iter().find(|e| e.id == "c1").unwrap();
    assert_eq!(el.content, Content::Code(CodeContent::default()));
}

#[test]
fn export_embeds_document_and_survives_html_round_trip() {
    let mut doc = sample::demo();
    let sid = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: sid.clone(),
        element: code_el(
            "c1",
            serde_json::json!({
                "type": "code",
                "name": "큐브",
                "html": "<canvas id=\"c\"></canvas>",
                "js": "import * as THREE from \"three\";\nconst s = '</script>';",
                "libraries": ["three"],
                "interactive": false
            }),
        ),
        index: None,
    }
    .apply(&mut doc)
    .unwrap();

    let frag = html::render_slide_fragment(&doc, &sid, &NoAssets).unwrap();
    assert!(frag.contains("class=\"sf-el sf-code\""));
    assert!(frag.contains("<div class=\"sf-code-box\" data-interactive=\"false\" data-sf-code=\"&lt;!DOCTYPE html&gt;"));
    assert!(frag.contains("<span class=\"sf-code-name\">큐브</span><span class=\"sf-code-libs\">three.js</span>"));

    let page = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    // 코드 안의 </script> 가 내보낸 문서를 깨지 않는다 (속성 안이라 이스케이프된다)
    assert!(page.contains("const s = &#39;&lt;\\/script&gt;&#39;;"));
    assert!(page.contains(".sf-code-box"), "런타임 CSS 에 코드 블록 모양이 있다");

    let (back, _) = slideflow_core::import::html::import(&page).unwrap();
    let el = back.slides[0].elements.iter().find(|e| e.id == "c1").unwrap();
    let Content::Code(c) = &el.content else {
        panic!("코드 블록이 돌아오지 않음")
    };
    assert_eq!(c.libraries, vec!["three".to_string()]);
    assert!(!c.interactive);
    assert!(c.js.contains("const s = '</script>';"));
}
