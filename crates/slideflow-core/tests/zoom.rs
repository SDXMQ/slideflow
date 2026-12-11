//! 확대/축소 (Content::Zoom): 직렬화, 축소판 내보내기, 구역 끝 계산.

use slideflow_core::export::html::{self, AssetResolver};
use slideflow_core::model::*;
use slideflow_core::{Command, sample};

struct NoAssets;
impl AssetResolver for NoAssets {
    fn url(&self, _: &Asset) -> Option<String> {
        None
    }
}

fn zoom_el(id: &str, target: &str, section: bool) -> Element {
    serde_json::from_value(serde_json::json!({
        "id": id,
        "frame": { "x": 100, "y": 100, "w": 480, "h": 270 },
        "style": { "opacity": 1 },
        "effects": [],
        "animations": [],
        "content": { "type": "zoom", "slideId": target, "section": section }
    }))
    .unwrap()
}

#[test]
fn zoom_round_trips_with_defaults() {
    let el = zoom_el("z1", "s9", false);
    let Content::Zoom(z) = &el.content else {
        panic!("확대/축소 아님")
    };
    assert!(z.return_to_zoom, "돌아오기 기본값은 켬");
    assert!(!z.section);
    let json = serde_json::to_value(&el.content).unwrap();
    assert_eq!(json, serde_json::json!({ "type": "zoom", "slideId": "s9", "returnToZoom": true }));
    assert!(
        ZoomContent {
            slide_id: String::new(),
            section: false,
            return_to_zoom: true
        }
        .validate()
        .is_err()
    );
}

#[test]
fn zoom_renders_thumbnail_without_duplicate_slides() {
    let mut doc = sample::demo();
    let target = doc.slides[1].id.clone();
    let target_el = doc.slides[1].elements[0].id.clone();
    let first = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: first.clone(),
        element: zoom_el("z1", &target, false),
        index: None,
    }
    .apply(&mut doc)
    .unwrap();
    let frag = html::render_slide_fragment(&doc, &first, &NoAssets).unwrap();
    assert!(frag.contains("class=\"sf-el sf-zoom\""));
    assert!(frag.contains(&format!("data-zoom-target=\"{target}\" data-zoom-end=\"{target}\"")));
    assert!(frag.contains("data-zoom-return"));
    assert!(frag.contains("data-noadvance"));
    assert!(frag.contains("class=\"sf-zoom-view\""));
    // 축소판은 쇼의 슬라이드·개체로 잡히지 않는다
    assert_eq!(frag.matches("class=\"sf-slide\"").count(), 1);
    assert_eq!(frag.matches("<section").count(), frag.matches("</section>").count());
    assert!(!frag.contains(&format!("data-el-id=\"{target_el}\"")));
    assert!(frag.contains(&format!("data-zoom-el=\"{target_el}\"")));
    // 대상 슬라이드 크기(1920x1080 기준)를 개체에 맞게 줄인다: 480/1920 = 0.25
    assert!(frag.contains("transform:scale(0.25)"));

    // 없는 슬라이드를 가리키면 자리 표시
    doc.slides[0].elements.push(zoom_el("z2", "없음", false));
    let frag = html::render_slide_fragment(&doc, &first, &NoAssets).unwrap();
    assert!(frag.contains("sf-zoom-missing"));
}

#[test]
fn zoom_into_itself_does_not_recurse() {
    let mut doc = sample::demo();
    let first = doc.slides[0].id.clone();
    doc.slides[0].elements.push(zoom_el("z1", &first, false));
    let frag = html::render_slide_fragment(&doc, &first, &NoAssets).unwrap();
    assert_eq!(frag.matches("class=\"sf-zoom-view\"").count(), 1);
}

#[test]
fn section_zoom_ends_at_last_visible_slide_of_section() {
    let mut doc = sample::demo();
    while doc.slides.len() < 5 {
        let mut s = doc.slides[1].clone();
        s.id = format!("extra{}", doc.slides.len());
        doc.slides.push(s);
    }
    let ids: Vec<Id> = doc.slides.iter().map(|s| s.id.clone()).collect();
    doc.sections = vec![
        Section {
            id: "a".into(),
            name: "기본".into(),
            first: ids[0].clone(),
        },
        Section {
            id: "b".into(),
            name: "본문".into(),
            first: ids[1].clone(),
        },
        Section {
            id: "c".into(),
            name: "끝".into(),
            first: ids[4].clone(),
        },
    ];
    doc.slides[3].hidden = true;
    assert_eq!(html::zoom_section_end(&doc, &ids[1]), ids[2], "숨긴 슬라이드는 건너뜀");
    assert_eq!(html::zoom_section_end(&doc, &ids[4]), ids[4]);
    assert_eq!(html::zoom_section_end(&doc, &ids[2]), ids[2], "구역 시작이 아니면 그 슬라이드");

    doc.slides[0].elements.push(zoom_el("z1", &ids[1], true));
    let frag = html::render_slide_fragment(&doc, &ids[0], &NoAssets).unwrap();
    assert!(frag.contains(&format!("data-zoom-target=\"{}\" data-zoom-end=\"{}\"", ids[1], ids[2])));
}
