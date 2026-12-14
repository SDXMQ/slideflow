//! 사용자 경로 도형: 저장 형식, SVG 내보내기, 도형 ↔ 경로 바꾸기, 값 검사.

use slideflow_core::export::html::{self, ExportOptions, NoAssets};
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Presentation};

fn el(id: &str, content: Content) -> Element {
    Element {
        lock_aspect: false,
        locked: false,
        web: Default::default(),
        id: id.into(),
        frame: Frame {
            x: 100.0,
            y: 100.0,
            w: 400.0,
            h: 200.0,
            rotation: 0.0,
        },
        style: Style {
            fill: Fill::Solid { color: "#2563eb".into() },
            ..Style::default()
        },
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

fn triangle_with_curve() -> PathContent {
    PathContent {
        subpaths: vec![SubPath {
            nodes: vec![
                PathNode::at(0.0, 1.0),
                PathNode {
                    cin: Some([0.25, 0.0]),
                    cout: Some([0.75, 0.0]),
                    smooth: true,
                    ..PathNode::at(0.5, 0.0)
                },
                PathNode::at(1.0, 1.0),
            ],
            closed: true,
        }],
        evenodd: false,
    }
}

fn deck(content: Content) -> Presentation {
    let mut doc = Presentation::new("경로 도형");
    doc.slides[0].elements = vec![el("p1", content)];
    doc
}

#[test]
fn path_json_round_trips() {
    let c = Content::Path(triangle_with_curve());
    let v = serde_json::to_value(&c).unwrap();
    assert_eq!(v["type"], "path");
    assert_eq!(v["subpaths"][0]["nodes"][1]["cout"], serde_json::json!([0.75, 0.0]));
    assert!(v["subpaths"][0]["nodes"][0].get("cin").is_none());
    let back: Content = serde_json::from_value(v).unwrap();
    assert_eq!(back, c);
}

#[test]
fn closed_path_exports_filled_svg_with_curves() {
    let out = html::render_deck(&deck(Content::Path(triangle_with_curve())), &NoAssets, &ExportOptions::default());
    assert!(out.contains("sf-shape-svg"), "{out}");
    // 비율 좌표를 400x200 으로 늘린 곡선: 앞 점은 핸들이 없어 자기 자리, 둘째 점의 cin 은 (100, 0)
    assert!(out.contains("M0 200 C0 200 100 0 200 0 C300 0 400 200 400 200 Z"), "{out}");
    assert!(out.contains("fill=\"#2563eb\""), "{out}");
    // 사각 배경으로 칠하지 않는다
    assert!(!out.contains("background:#2563eb"), "{out}");
}

#[test]
fn open_path_is_drawn_as_a_line() {
    let line = PathContent {
        subpaths: vec![SubPath {
            nodes: vec![PathNode::at(0.0, 0.0), PathNode::at(0.5, 1.0), PathNode::at(1.0, 0.0)],
            closed: false,
        }],
        evenodd: false,
    };
    let out = html::render_deck(&deck(Content::Path(line)), &NoAssets, &ExportOptions::default());
    assert!(out.contains("d=\"M0 0 L200 200 L400 0\" fill=\"none\""), "{out}");
}

#[test]
fn shape_converts_to_path_and_back_with_undo() {
    let shape = Content::Shape {
        shape: ShapeKind::Triangle,
        adjust: vec![],
        flip_h: false,
        flip_v: false,
    };
    let mut ed = Editor::new(deck(shape.clone()));
    ed.apply(Command::SetContent {
        element_id: "p1".into(),
        content: Content::Path(triangle_with_curve()),
    })
    .unwrap();
    assert!(matches!(ed.doc().slides[0].elements[0].content, Content::Path(_)));
    assert!(ed.undo());
    assert_eq!(ed.doc().slides[0].elements[0].content, shape);
    // 다른 종류로는 여전히 바꿀 수 없다
    let err = ed.apply(Command::SetContent {
        element_id: "p1".into(),
        content: Content::Text(TextContent::default()),
    });
    assert!(err.is_err());
}

#[test]
fn invalid_paths_are_rejected() {
    let mut ed = Editor::new(deck(Content::Path(triangle_with_curve())));
    let one_point = PathContent {
        subpaths: vec![SubPath {
            nodes: vec![PathNode::at(0.0, 0.0)],
            closed: false,
        }],
        evenodd: false,
    };
    let mut nan = triangle_with_curve();
    nan.subpaths[0].nodes[1].cout = Some([f32::NAN, 0.0]);
    let empty = PathContent {
        subpaths: vec![],
        evenodd: false,
    };
    for bad in [one_point, nan, empty] {
        let r = ed.apply(Command::SetContent {
            element_id: "p1".into(),
            content: Content::Path(bad),
        });
        assert!(r.is_err());
    }
}

/* ───────── 도형 → 경로, 도형 병합 ───────── */

use slideflow_core::shape_ops::{MergeOp, merge_command, outline};

fn rect_at(id: &str, x: f32, y: f32, w: f32, h: f32) -> Element {
    let mut e = el(
        id,
        Content::Shape {
            shape: ShapeKind::Rect,
            adjust: vec![],
            flip_h: false,
            flip_v: false,
        },
    );
    e.frame = Frame { x, y, w, h, rotation: 0.0 };
    e
}

/// 두 사각형: (0,0)-(200,200) 과 (100,100)-(300,300)
fn two_rects() -> Editor {
    let mut doc = Presentation::new("병합");
    doc.slides[0].elements = vec![rect_at("a", 0.0, 0.0, 200.0, 200.0), rect_at("b", 100.0, 100.0, 200.0, 200.0)];
    Editor::new(doc)
}

/// 경로 도형의 넓이 (짝홀, 직선 꼭짓점만, px)
fn area(e: &Element) -> f32 {
    let Content::Path(p) = &e.content else {
        panic!("경로 도형이 아님")
    };
    p.subpaths
        .iter()
        .map(|sp| {
            let n = &sp.nodes;
            let s: f32 = (0..n.len())
                .map(|i| {
                    let (a, b) = (n[i], n[(i + 1) % n.len()]);
                    a.x * b.y - b.x * a.y
                })
                .sum();
            (s / 2.0).abs() * e.frame.w * e.frame.h
        })
        .collect::<Vec<_>>()
        .iter()
        .fold((0.0, 0), |(acc, i), a| (if i == 0 { acc + a } else { acc - a }, i + 1))
        .0
}

fn merge(how: MergeOp) -> Editor {
    let mut ed = two_rects();
    let cmd = merge_command(ed.doc(), &["a".into(), "b".into()], how).unwrap();
    ed.apply(cmd).unwrap();
    ed
}

#[test]
fn union_keeps_first_id_and_removes_others() {
    let ed = merge(MergeOp::Union);
    let els = &ed.doc().slides[0].elements;
    assert_eq!(els.len(), 1);
    assert_eq!(els[0].id, "a");
    assert_eq!(
        (els[0].frame.x, els[0].frame.y, els[0].frame.w, els[0].frame.h),
        (0.0, 0.0, 300.0, 300.0)
    );
    assert!((area(&els[0]) - 70000.0).abs() < 50.0, "{}", area(&els[0]));
}

#[test]
fn intersect_and_subtract() {
    let ed = merge(MergeOp::Intersect);
    let e = &ed.doc().slides[0].elements[0];
    assert_eq!((e.frame.x, e.frame.y, e.frame.w, e.frame.h), (100.0, 100.0, 100.0, 100.0));

    let ed = merge(MergeOp::Subtract);
    let e = &ed.doc().slides[0].elements[0];
    assert_eq!((e.frame.w, e.frame.h), (200.0, 200.0));
    assert!((area(e) - 30000.0).abs() < 50.0, "{}", area(e));
}

#[test]
fn combine_makes_a_hole_where_they_overlap() {
    let ed = merge(MergeOp::Combine);
    let e = &ed.doc().slides[0].elements[0];
    let Content::Path(p) = &e.content else { panic!() };
    assert!(p.evenodd);
    // 두 L 자 조각 (겹친 정사각형은 비움)
    assert_eq!(p.subpaths.len(), 2);
}

#[test]
fn fragment_splits_into_three_and_undoes_in_one_step() {
    let mut ed = merge(MergeOp::Fragment);
    let els = &ed.doc().slides[0].elements;
    assert_eq!(els.len(), 3);
    assert_eq!(els[0].id, "a");
    let total: f32 = els.iter().map(area).sum();
    assert!((total - 70000.0).abs() < 100.0, "{total}");
    assert!(ed.undo());
    let els = &ed.doc().slides[0].elements;
    assert_eq!(els.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
    assert!(matches!(els[0].content, Content::Shape { .. }));
}

#[test]
fn merge_rejects_lines_and_empty_results() {
    let mut doc = Presentation::new("병합");
    let mut line = rect_at("l", 0.0, 0.0, 100.0, 10.0);
    line.content = Content::Shape {
        shape: ShapeKind::Line,
        adjust: vec![],
        flip_h: false,
        flip_v: false,
    };
    doc.slides[0].elements = vec![rect_at("a", 0.0, 0.0, 50.0, 50.0), rect_at("b", 500.0, 500.0, 50.0, 50.0), line];
    assert!(merge_command(&doc, &["a".into(), "l".into()], MergeOp::Union).is_err());
    assert!(merge_command(&doc, &["a".into(), "b".into()], MergeOp::Intersect).is_err());
    assert!(merge_command(&doc, &["a".into()], MergeOp::Union).is_err());
}

#[test]
fn rotated_shapes_merge_in_slide_coordinates() {
    let mut doc = Presentation::new("병합");
    let mut b = rect_at("b", 0.0, 0.0, 200.0, 200.0);
    b.frame.rotation = 45.0;
    doc.slides[0].elements = vec![rect_at("a", 0.0, 0.0, 200.0, 200.0), b];
    let mut ed = Editor::new(doc);
    ed.apply(merge_command(ed.doc(), &["a".into(), "b".into()], MergeOp::Union).unwrap())
        .unwrap();
    let e = &ed.doc().slides[0].elements[0];
    // 45° 돌린 정사각형의 대각선 = 200√2
    assert!((e.frame.w - 282.84).abs() < 0.5, "{}", e.frame.w);
}

#[test]
fn outline_turns_shapes_into_editable_points() {
    let tri = Content::Shape {
        shape: ShapeKind::Triangle,
        adjust: vec![],
        flip_h: false,
        flip_v: false,
    };
    let p = outline(&el("t", tri)).unwrap();
    assert_eq!(p.subpaths.len(), 1);
    assert!(p.subpaths[0].closed);
    assert_eq!(p.subpaths[0].nodes.len(), 3);
    // 타원은 곡선 핸들이 있는 부드러운 점들
    let ell = Content::Shape {
        shape: ShapeKind::Ellipse,
        adjust: vec![],
        flip_h: false,
        flip_v: false,
    };
    let p = outline(&el("e", ell)).unwrap();
    let nodes = &p.subpaths[0].nodes;
    assert!(
        nodes.len() >= 4 && nodes.iter().all(|n| n.cin.is_some() && n.cout.is_some() && n.smooth),
        "{nodes:?}"
    );
    // 비율 좌표 안
    assert!(nodes.iter().all(|n| (-0.01..=1.01).contains(&n.x) && (-0.01..=1.01).contains(&n.y)));
}
