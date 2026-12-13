//! 깨진·이상한 입력에도 문서가 망가지지 않는지 (docs/ROADMAP.md §1·§2).

use std::io::Cursor;

use slideflow_core::export::html::{self, DataUriResolver, ExportOptions};
use slideflow_core::format::sflow;
use slideflow_core::import;
use slideflow_core::model::*;
use slideflow_core::objects::ChartContent;
use slideflow_core::{Command, Editor, MemoryAssets, Presentation, assets};

fn el(content: Content) -> Element {
    Element {
        lock_aspect: false,
        locked: false,
        web: Default::default(),
        id: String::new(),
        frame: Frame {
            x: 10.0,
            y: 20.0,
            w: 300.0,
            h: 100.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content,
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        name: None,
        hidden: false,
    }
}

fn text(t: &str) -> Content {
    Content::Text(TextContent {
        paragraphs: vec![Paragraph {
            runs: vec![Run::plain(t)],
            ..Default::default()
        }],
        ..Default::default()
    })
}

fn chart(values: Vec<Option<f64>>) -> ChartContent {
    serde_json::from_value(serde_json::json!({
        "kind": "column",
        "categories": ["가", "나", "다"],
        "series": [{ "name": "A", "values": values }],
    }))
    .unwrap()
}

#[test]
fn non_finite_numbers_are_rejected_and_doc_still_loads() {
    let mut doc = Presentation::new("t");
    let sid = doc.slides[0].id.clone();
    let mut bad = el(text("x"));
    bad.frame.x = f32::INFINITY;
    let cmd = Command::InsertElement {
        slide_id: sid.clone(),
        index: None,
        element: bad,
    };
    assert!(cmd.apply(&mut doc).is_err());

    // JSON 으로 들어온 1e39 는 f32 로 읽으면 무한대가 된다.
    let good = Command::InsertElement {
        slide_id: sid,
        index: None,
        element: el(text("x")),
    };
    let json = serde_json::to_string(&good).unwrap().replace("\"x\":10.0", "\"x\":1e39");
    assert!(json.contains("1e39"));
    let cmd: Command = serde_json::from_str(&json).unwrap();
    assert!(cmd.apply(&mut doc).is_err());
    assert!(Presentation::from_json(&doc.to_json().unwrap()).is_ok());
}

#[test]
fn load_raises_id_counter_above_existing_ids() {
    let mut doc = Presentation::new("t");
    let sid = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: sid,
        index: None,
        element: Element {
            id: "e41".into(),
            ..el(text("x"))
        },
    }
    .apply(&mut doc)
    .unwrap();
    doc.meta.id_counter = 0;
    let mut back = Presentation::from_json(&doc.to_json().unwrap()).unwrap();
    assert_eq!(back.next_id("e"), "e42");
}

#[test]
fn chart_with_mismatched_values_loads_and_renders() {
    let mut doc = Presentation::new("t");
    let mut c = chart(vec![Some(1.0), Some(2.0), Some(3.0)]);
    c.series[0].values.push(Some(4.0)); // 항목 3개, 값 4개
    let mut e = el(Content::Chart(c.clone()));
    e.id = "e9".into();
    doc.slides[0].elements.push(e.clone());
    // 고치기 전 문서를 그대로 그려도 멈추지 않아야 한다.
    let _ = html::render_deck(&doc, &DataUriResolver(&MemoryAssets::default()), &ExportOptions::default());

    let back = Presentation::from_json(&doc.to_json().unwrap()).unwrap();
    let Content::Chart(fixed) = &back.slides[0].elements[0].content else {
        panic!()
    };
    assert_eq!(fixed.series[0].values.len(), 3);
    assert!(fixed.validate().is_ok());

    c.series[0].values.truncate(1); // 값이 모자라도
    doc.slides[0].elements[0].content = Content::Chart(c);
    let _ = html::render_deck(&doc, &DataUriResolver(&MemoryAssets::default()), &ExportOptions::default());
}

#[test]
fn inserting_a_copied_slide_remaps_groups_and_interaction_targets() {
    let mut ed = Editor::new(Presentation::new("t"));
    let sid = ed.doc().slides[0].id.clone();
    for t in ["a", "b"] {
        ed.apply(Command::InsertElement {
            slide_id: sid.clone(),
            index: None,
            element: el(text(t)),
        })
        .unwrap();
    }
    let mut slide = ed.doc().slides[0].clone();
    let (a, b) = (slide.elements[0].id.clone(), slide.elements[1].id.clone());
    slide.groups = vec![vec![a.clone(), b.clone()]];
    slide.elements[0].interactions = vec![Interaction {
        trigger: InteractionTrigger::Click,
        action: InteractionAction::Show { targets: vec![b.clone()] },
    }];
    slide.id = String::new();
    ed.apply(Command::InsertSlide { index: None, slide }).unwrap();

    let copy = &ed.doc().slides[1];
    let (na, nb) = (copy.elements[0].id.clone(), copy.elements[1].id.clone());
    assert!(na != a && nb != b);
    assert_eq!(copy.groups, vec![vec![na, nb.clone()]]);
    assert_eq!(
        copy.elements[0].interactions[0].action,
        InteractionAction::Show { targets: vec![nb] }
    );
}

#[test]
fn inserting_a_slide_with_duplicate_ids_inside_gets_unique_ids() {
    let mut doc = Presentation::new("t");
    let mut slide = Slide::new(String::new());
    for _ in 0..2 {
        slide.elements.push(Element {
            id: "dup".into(),
            ..el(text("x"))
        });
    }
    Command::InsertSlide { index: None, slide }.apply(&mut doc).unwrap();
    let els = &doc.slides[1].elements;
    assert_ne!(els[0].id, els[1].id);
}

#[test]
fn set_frames_with_repeated_id_undoes_to_the_original() {
    let mut ed = Editor::new(Presentation::new("t"));
    let sid = ed.doc().slides[0].id.clone();
    ed.apply(Command::InsertElement {
        slide_id: sid,
        index: None,
        element: el(text("x")),
    })
    .unwrap();
    let id = ed.doc().slides[0].elements[0].id.clone();
    let original = ed.doc().slides[0].elements[0].frame;
    let f = |x| Frame { x, ..original };
    ed.apply(Command::SetFrames {
        frames: vec![(id.clone(), f(100.0)), (id.clone(), f(200.0))],
    })
    .unwrap();
    assert_eq!(ed.doc().slides[0].elements[0].frame.x, 200.0);
    ed.undo();
    assert_eq!(ed.doc().slides[0].elements[0].frame, original);
}

#[test]
fn html_reimport_drops_unused_assets_so_sflow_save_works() {
    let mut doc = Presentation::new("t");
    let mut store = MemoryAssets::default();
    // 등록만 하고 슬라이드에서 쓰지 않는 그림 (예: 지운 그림)
    assets::register_asset(&mut doc, &mut store, AssetKind::Image, "image/png", vec![1, 2, 3], None);
    let out = html::render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    let (back, back_assets) = import::html::import(&out).unwrap();
    assert!(back.assets.is_empty());
    assert!(sflow::save(Cursor::new(Vec::new()), &back, &back_assets).is_ok());
}
