//! 잉크(그리기) 요소: 직렬화, SVG 내보내기, HTML 왕복.

use pretty_assertions::assert_eq;
use slideflow_core::export::html::{self, ExportOptions, NoAssets};
use slideflow_core::import;
use slideflow_core::model::*;
use slideflow_core::{Command, Presentation};

fn ink_el(points: Vec<[f32; 2]>, highlighter: bool) -> Element {
    Element {
        lock_aspect: false,
        locked: false,
        web: Default::default(),
        id: String::new(),
        frame: Frame {
            x: 100.0,
            y: 50.0,
            w: 200.0,
            h: 100.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content: Content::Ink {
            view_width: 200.0,
            view_height: 100.0,
            strokes: vec![Stroke {
                points,
                color: "#ff0000".into(),
                width: 4.0,
                opacity: if highlighter { 0.5 } else { 1.0 },
                highlighter,
            }],
        },
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        name: None,
        hidden: false,
    }
}

fn doc_with(el: Element) -> Presentation {
    let mut doc = Presentation::new("잉크");
    let sid = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: sid,
        index: None,
        element: el,
    }
    .apply(&mut doc)
    .unwrap();
    doc
}

#[test]
fn ink_json_shape() {
    let doc = doc_with(ink_el(vec![[1.0, 2.0], [3.5, 4.0]], false));
    let json = doc.to_json().unwrap();
    assert!(json.contains("\"type\": \"ink\""));
    assert!(json.contains("\"viewWidth\": 200.0"));
    assert!(json.contains("\"strokes\""));
    // highlighter=false 는 생략
    assert!(!json.contains("highlighter"));
    assert_eq!(Presentation::from_json(&json).unwrap(), doc);
}

#[test]
fn ink_stroke_defaults() {
    let s: Stroke = serde_json::from_str(r##"{"points":[[0,0]],"color":"#000","width":2}"##).unwrap();
    assert_eq!(s.opacity, 1.0);
    assert!(!s.highlighter);
}

#[test]
fn ink_path_smoothing() {
    assert_eq!(html::ink_path(&[]), "");
    assert_eq!(html::ink_path(&[[1.0, 2.0]]), "M1 2l0 0");
    assert_eq!(html::ink_path(&[[0.0, 0.0], [10.0, 0.0]]), "M0 0L10 0");
    assert_eq!(html::ink_path(&[[0.0, 0.0], [10.0, 0.0], [10.0, 10.0]]), "M0 0Q10 0 10 5L10 10");
}

#[test]
fn ink_exports_inline_svg() {
    let doc = doc_with(ink_el(vec![[0.0, 0.0], [10.0, 0.0], [10.0, 10.0]], false));
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(out.contains("class=\"sf-el sf-ink\""));
    assert!(out.contains("viewBox=\"0 0 200 100\" preserveAspectRatio=\"none\""));
    assert!(out.contains("d=\"M0 0Q10 0 10 5L10 10\""));
    assert!(out.contains("stroke=\"#ff0000\" stroke-width=\"4\" stroke-linecap=\"round\""));
    assert!(!out.contains("stroke-opacity"));
}

#[test]
fn highlighter_is_translucent_and_multiplied() {
    let doc = doc_with(ink_el(vec![[0.0, 0.0], [10.0, 0.0]], true));
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(out.contains("stroke-opacity=\"0.5\""));
    assert!(out.contains("mix-blend-mode:multiply"));
}

#[test]
fn ink_color_is_sanitized() {
    let mut el = ink_el(vec![[0.0, 0.0]], false);
    if let Content::Ink { strokes, .. } = &mut el.content {
        strokes[0].color = "red\"/><script>".into();
    }
    let out = html::render_deck(&doc_with(el), &NoAssets, &ExportOptions::default());
    assert!(out.contains("stroke=\"transparent\""));
    assert!(!out.contains("<script>\""));
}

#[test]
fn ink_html_roundtrip() {
    let doc = doc_with(ink_el(vec![[0.5, 0.25], [10.0, 0.0], [10.0, 10.0]], true));
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    let (back, _) = import::html::import(&out).unwrap();
    assert_eq!(back, doc);
}
