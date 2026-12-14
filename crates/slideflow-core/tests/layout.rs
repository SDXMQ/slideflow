//! 오토 레이아웃 (프레임 + flex·grid): 계산, Undo, 내보내기.

use slideflow_core::export::html::{ExportOptions, NoAssets, render_deck};
use slideflow_core::layout::{layout_slide, relayout};
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Presentation};

fn el(id: &str, x: f32, y: f32, w: f32, h: f32, content: Content) -> Element {
    Element {
        id: id.into(),
        frame: Frame { x, y, w, h, rotation: 0.0 },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content,
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        lock_aspect: false,
        locked: false,
        web: Default::default(),
        name: None,
        hidden: false,
    }
}

fn boxel(id: &str, w: f32, h: f32) -> Element {
    el(
        id,
        0.0,
        0.0,
        w,
        h,
        Content::Shape {
            shape: ShapeKind::Rect,
            adjust: vec![],
            flip_h: false,
            flip_v: false,
        },
    )
}

fn frame(id: &str, f: (f32, f32, f32, f32), layout: AutoLayout, children: &[&str]) -> Element {
    el(
        id,
        f.0,
        f.1,
        f.2,
        f.3,
        Content::Frame(FrameContent {
            layout,
            children: children.iter().map(|c| c.to_string()).collect(),
            clip: false,
        }),
    )
}

fn row(gap: f32, padding: f32) -> AutoLayout {
    AutoLayout {
        mode: LayoutMode::Row,
        gap,
        padding: [padding; 4],
        ..Default::default()
    }
}

fn doc_with(elements: Vec<Element>) -> Presentation {
    let mut doc = Presentation::new("t");
    doc.slides[0].elements = elements;
    doc
}

fn applied(doc: &Presentation) -> Presentation {
    Editor::new(doc.clone()).into_doc()
}

fn frame_of(doc: &Presentation, id: &str) -> Frame {
    doc.element(id).unwrap().frame
}

fn xywh(f: Frame) -> (f32, f32, f32, f32) {
    (f.x, f.y, f.w, f.h)
}

#[test]
fn row_places_children_with_padding_gap_and_alignment() {
    let mut l = row(20.0, 10.0);
    l.align = LayoutAlign::Center;
    let doc = applied(&doc_with(vec![
        frame("f", (100.0, 50.0, 600.0, 120.0), l, &["a", "b"]),
        boxel("a", 100.0, 40.0),
        boxel("b", 80.0, 60.0),
    ]));
    assert_eq!(xywh(frame_of(&doc, "f")), (100.0, 50.0, 600.0, 120.0));
    // 안쪽 상자: x 110, y 60, 높이 100 → 가운데 정렬
    assert_eq!(xywh(frame_of(&doc, "a")), (110.0, 90.0, 100.0, 40.0));
    assert_eq!(xywh(frame_of(&doc, "b")), (230.0, 80.0, 80.0, 60.0));
}

#[test]
fn justify_end_and_space_between() {
    let mut l = row(10.0, 0.0);
    l.justify = LayoutJustify::End;
    let doc = applied(&doc_with(vec![
        frame("f", (0.0, 0.0, 300.0, 50.0), l.clone(), &["a", "b"]),
        boxel("a", 50.0, 50.0),
        boxel("b", 50.0, 50.0),
    ]));
    assert_eq!(frame_of(&doc, "a").x, 190.0);
    assert_eq!(frame_of(&doc, "b").x, 250.0);

    l.justify = LayoutJustify::SpaceBetween;
    let doc = applied(&doc_with(vec![
        frame("f", (0.0, 0.0, 300.0, 50.0), l, &["a", "b", "c"]),
        boxel("a", 50.0, 50.0),
        boxel("b", 50.0, 50.0),
        boxel("c", 50.0, 50.0),
    ]));
    assert_eq!(frame_of(&doc, "a").x, 0.0);
    assert_eq!(frame_of(&doc, "b").x, 125.0);
    assert_eq!(frame_of(&doc, "c").x, 250.0);
}

#[test]
fn fill_children_share_remaining_space_and_stretch_cross_axis() {
    let mut a = boxel("a", 100.0, 40.0);
    a.web.item = LayoutItem {
        width: SizeMode::Fill,
        height: SizeMode::Fill,
    };
    let mut c = boxel("c", 10.0, 40.0);
    c.web.item.width = SizeMode::Fill;
    let doc = applied(&doc_with(vec![
        frame("f", (0.0, 0.0, 500.0, 100.0), row(10.0, 0.0), &["a", "b", "c"]),
        a,
        boxel("b", 80.0, 40.0),
        c,
    ]));
    // 남은 공간 500 - 80 - 20 = 400 을 둘이 나눈다
    assert_eq!(xywh(frame_of(&doc, "a")), (0.0, 0.0, 200.0, 100.0));
    assert_eq!(xywh(frame_of(&doc, "b")), (210.0, 0.0, 80.0, 40.0));
    assert_eq!(xywh(frame_of(&doc, "c")), (300.0, 0.0, 200.0, 40.0));
}

#[test]
fn hug_frame_sizes_to_children_and_nests() {
    let mut inner = frame(
        "in",
        (0.0, 0.0, 10.0, 10.0),
        AutoLayout {
            mode: LayoutMode::Column,
            gap: 5.0,
            ..Default::default()
        },
        &["a", "b"],
    );
    inner.web.item = LayoutItem {
        width: SizeMode::Hug,
        height: SizeMode::Hug,
    };
    let mut outer = frame("out", (40.0, 40.0, 10.0, 10.0), row(8.0, 12.0), &["in", "c"]);
    outer.web.item = LayoutItem {
        width: SizeMode::Hug,
        height: SizeMode::Hug,
    };
    let doc = applied(&doc_with(vec![
        outer,
        inner,
        boxel("a", 60.0, 20.0),
        boxel("b", 40.0, 30.0),
        boxel("c", 50.0, 70.0),
    ]));
    // 안쪽 프레임: 60 x (20 + 5 + 30)
    assert_eq!(xywh(frame_of(&doc, "in")), (52.0, 52.0, 60.0, 55.0));
    assert_eq!(xywh(frame_of(&doc, "a")), (52.0, 52.0, 60.0, 20.0));
    assert_eq!(xywh(frame_of(&doc, "b")), (52.0, 77.0, 40.0, 30.0));
    // 바깥 프레임: (60 + 8 + 50 + 24) x (70 + 24)
    assert_eq!(xywh(frame_of(&doc, "out")), (40.0, 40.0, 142.0, 94.0));
    assert_eq!(frame_of(&doc, "c").x, 120.0);
}

#[test]
fn wrap_breaks_lines_with_cross_gap() {
    let mut l = row(10.0, 0.0);
    l.wrap = true;
    l.cross_gap = 6.0;
    let doc = applied(&doc_with(vec![
        frame("f", (0.0, 0.0, 230.0, 200.0), l, &["a", "b", "c"]),
        boxel("a", 100.0, 30.0),
        boxel("b", 100.0, 40.0),
        boxel("c", 100.0, 20.0),
    ]));
    assert_eq!(xywh(frame_of(&doc, "b")), (110.0, 0.0, 100.0, 40.0));
    assert_eq!(xywh(frame_of(&doc, "c")), (0.0, 46.0, 100.0, 20.0));
}

#[test]
fn grid_columns_rows_and_fill() {
    let l = AutoLayout {
        mode: LayoutMode::Grid,
        columns: 2,
        gap: 20.0,
        cross_gap: 10.0,
        padding: [5.0; 4],
        ..Default::default()
    };
    let mut a = boxel("a", 50.0, 30.0);
    a.web.item.width = SizeMode::Fill;
    let doc = applied(&doc_with(vec![
        frame("g", (0.0, 0.0, 430.0, 300.0), l, &["a", "b", "c"]),
        a,
        boxel("b", 60.0, 50.0),
        boxel("c", 70.0, 40.0),
    ]));
    // 열 너비 (420 - 20) / 2 = 200
    assert_eq!(xywh(frame_of(&doc, "a")), (5.0, 5.0, 200.0, 30.0));
    assert_eq!(xywh(frame_of(&doc, "b")), (225.0, 5.0, 60.0, 50.0));
    assert_eq!(xywh(frame_of(&doc, "c")), (5.0, 65.0, 70.0, 40.0));
}

#[test]
fn moving_frame_moves_children_and_undo_restores() {
    let mut ed = Editor::new(doc_with(vec![
        frame("f", (0.0, 0.0, 300.0, 100.0), row(0.0, 10.0), &["a"]),
        boxel("a", 50.0, 50.0),
    ]));
    assert_eq!(xywh(frame_of(ed.doc(), "a")), (10.0, 10.0, 50.0, 50.0));
    ed.apply(Command::SetFrames {
        frames: vec![(
            "f".into(),
            Frame {
                x: 100.0,
                y: 200.0,
                w: 300.0,
                h: 100.0,
                rotation: 0.0,
            },
        )],
    })
    .unwrap();
    assert_eq!(xywh(frame_of(ed.doc(), "a")), (110.0, 210.0, 50.0, 50.0));
    // 자식을 끌어도 레이아웃이 제자리로 돌려놓는다
    ed.apply(Command::SetFrames {
        frames: vec![(
            "a".into(),
            Frame {
                x: 500.0,
                y: 500.0,
                w: 70.0,
                h: 50.0,
                rotation: 0.0,
            },
        )],
    })
    .unwrap();
    assert_eq!(xywh(frame_of(ed.doc(), "a")), (110.0, 210.0, 70.0, 50.0));
    assert!(ed.undo());
    assert!(ed.undo());
    assert_eq!(xywh(frame_of(ed.doc(), "a")), (10.0, 10.0, 50.0, 50.0));
    assert!(relayout(ed.doc()).is_empty(), "undo 뒤에도 레이아웃이 맞아야 함");
}

#[test]
fn bad_children_are_ignored_and_sanitized() {
    // 없는 요소·자기 자신·순환
    let doc = doc_with(vec![
        frame("f", (0.0, 0.0, 300.0, 100.0), row(0.0, 0.0), &["f", "zzz", "g"]),
        frame("g", (0.0, 0.0, 100.0, 100.0), row(0.0, 0.0), &["f", "a"]),
        boxel("a", 10.0, 10.0),
    ]);
    let out = layout_slide(&doc.slides[0]);
    assert!(out.iter().all(|(id, _)| id != "f"), "f 는 g 의 자식이 될 수 없다 (순환)");

    // 다른 프레임이 가진 자식은 붙여넣은 프레임에서 빠진다
    let mut doc = doc_with(vec![
        frame("f", (0.0, 0.0, 300.0, 100.0), row(0.0, 0.0), &["a"]),
        boxel("a", 10.0, 10.0),
    ]);
    let sid = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: sid,
        index: None,
        element: frame("", (0.0, 0.0, 10.0, 10.0), row(0.0, 0.0), &["a", "nope"]),
    }
    .apply(&mut doc)
    .unwrap();
    let Content::Frame(fc) = &doc.slides[0].elements[2].content else {
        panic!()
    };
    assert!(fc.children.is_empty());

    // 잘못된 값
    let mut bad = row(0.0, 0.0);
    bad.columns = 0;
    let sid = doc.slides[0].id.clone();
    assert!(
        Command::InsertElement {
            slide_id: sid,
            index: None,
            element: frame("", (0.0, 0.0, 10.0, 10.0), bad, &[]),
        }
        .apply(&mut doc)
        .is_err()
    );
}

#[test]
fn export_nests_children_in_flex_container() {
    let mut a = boxel("a", 100.0, 40.0);
    a.web.item.width = SizeMode::Fill;
    let mut l = row(12.0, 8.0);
    l.justify = LayoutJustify::Center;
    let mut f = frame("f", (100.0, 50.0, 600.0, 120.0), l, &["a", "b"]);
    f.style.fill = Fill::Solid { color: "#eeeeee".into() };
    let doc = applied(&doc_with(vec![f, a, boxel("b", 80.0, 60.0), boxel("c", 10.0, 10.0)]));
    let html = render_deck(&doc, &NoAssets, &ExportOptions::default());

    let open_f = html.find("data-el-id=\"f\"").unwrap();
    let open_a = html.find("data-el-id=\"a\"").unwrap();
    let open_b = html.find("data-el-id=\"b\"").unwrap();
    let open_c = html.find("data-el-id=\"c\"").unwrap();
    let f_tag = &html[html[..open_f].rfind("<div").unwrap()..];
    let f_tag = &f_tag[..f_tag.find('>').unwrap()];
    assert!(f_tag.contains("sf-frame sf-layout"), "{f_tag}");
    assert!(f_tag.contains("display:flex;flex-direction:row"), "{f_tag}");
    assert!(f_tag.contains("gap:0px 12px"), "{f_tag}");
    assert!(f_tag.contains("justify-content:center"), "{f_tag}");
    assert!(f_tag.contains("padding:8px 8px 8px 8px"), "{f_tag}");

    // 자식은 프레임 안 (프레임이 닫히기 전), 형제 c 는 밖
    let close_f = open_b + html[open_b..].find("</div>\n</div>").unwrap();
    assert!(open_f < open_a && open_a < open_b && open_b < close_f && close_f < open_c);
    let a_tag = &html[html[..open_a].rfind("<div").unwrap()..];
    let a_tag = &a_tag[..a_tag.find('>').unwrap()];
    assert!(a_tag.contains("sf-flow"), "{a_tag}");
    assert!(a_tag.contains("flex:1 1 0;min-width:0"), "{a_tag}");
    assert!(!a_tag.contains("left:"), "{a_tag}");
    let b_tag = &html[html[..open_b].rfind("<div").unwrap()..];
    let b_tag = &b_tag[..b_tag.find('>').unwrap()];
    assert!(b_tag.contains("width:80px;flex-shrink:0;height:60px"), "{b_tag}");
}

#[test]
fn export_grid_css() {
    let l = AutoLayout {
        mode: LayoutMode::Grid,
        columns: 3,
        gap: 16.0,
        cross_gap: 8.0,
        align: LayoutAlign::Center,
        ..Default::default()
    };
    let doc = applied(&doc_with(vec![
        frame("g", (0.0, 0.0, 400.0, 300.0), l, &["a"]),
        boxel("a", 50.0, 50.0),
    ]));
    let html = render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(html.contains("display:grid;grid-template-columns:repeat(3,minmax(0,1fr));column-gap:16px;row-gap:8px"));
    assert!(html.contains("align-items:center"));
}

#[test]
fn frame_round_trips_through_json() {
    let mut l = row(4.0, 2.0);
    l.wrap = true;
    let mut f = frame("f", (0.0, 0.0, 10.0, 10.0), l, &["a"]);
    f.web.item.width = SizeMode::Hug;
    let json = serde_json::to_string(&f).unwrap();
    assert!(json.contains("\"type\":\"frame\""), "{json}");
    assert!(json.contains("\"item\":{\"width\":\"hug\",\"height\":\"fixed\"}"), "{json}");
    let back: Element = serde_json::from_str(&json).unwrap();
    assert_eq!(back, f);
    // 비어 있는 프레임 JSON 도 읽힌다
    let e: Content = serde_json::from_str(r#"{"type":"frame"}"#).unwrap();
    assert_eq!(e, Content::Frame(FrameContent::default()));
}
