//! 재사용 컴포넌트: 원본 → 인스턴스 따라 바뀜, 재정의, 부품 추가·삭제, 분리, Undo.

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

fn rect(id: &str, x: f32, y: f32) -> Element {
    el(
        id,
        x,
        y,
        40.0,
        20.0,
        Content::Shape {
            shape: ShapeKind::Rect,
            adjust: vec![],
            flip_h: false,
            flip_v: false,
        },
    )
}

/// 원본 카드: 프레임(레이아웃 없음) m 안에 a, b
fn card_doc() -> Presentation {
    let mut doc = Presentation::new("t");
    let mut m = el(
        "m",
        100.0,
        100.0,
        200.0,
        100.0,
        Content::Frame(FrameContent {
            layout: AutoLayout::default(),
            children: vec!["a".into(), "b".into()],
            clip: false,
        }),
    );
    m.web.component = Some(ComponentRef::Main { name: "카드".into() });
    doc.slides[0].elements = vec![m, rect("a", 110.0, 110.0), rect("b", 160.0, 150.0)];
    doc.meta.id_counter = 100;
    doc
}

fn solid(c: &str) -> Style {
    Style {
        fill: Fill::Solid { color: c.into() },
        ..Default::default()
    }
}

fn instance_root(ed: &Editor) -> String {
    ed.doc().slides[0]
        .elements
        .iter()
        .find(|e| matches!(e.web.component, Some(ComponentRef::Instance { .. })))
        .unwrap()
        .id
        .clone()
}

fn part_for(ed: &Editor, source: &str) -> Element {
    ed.doc().slides[0]
        .elements
        .iter()
        .find(|e| matches!(&e.web.component, Some(ComponentRef::Part { source: s, .. }) if s == source))
        .cloned()
        .unwrap_or_else(|| panic!("{source} 부품 없음"))
}

fn place(ed: &mut Editor) -> String {
    let slide_id = ed.doc().slides[0].id.clone();
    ed.apply(Command::InsertInstance {
        slide_id,
        main_id: "m".into(),
        x: 500.0,
        y: 300.0,
    })
    .unwrap();
    instance_root(ed)
}

#[test]
fn instance_copies_parts_with_relative_positions() {
    let mut ed = Editor::new(card_doc());
    let root = place(&mut ed);
    let a = part_for(&ed, "a");
    let b = part_for(&ed, "b");
    assert_eq!((a.frame.x, a.frame.y), (510.0, 310.0));
    assert_eq!((b.frame.x, b.frame.y), (560.0, 350.0));
    let Content::Frame(fc) = &ed.doc().element(&root).unwrap().content else {
        panic!()
    };
    assert_eq!(fc.children, vec![a.id.clone(), b.id.clone()]);
    // 한 번 Undo 면 인스턴스와 부품이 모두 사라진다
    assert!(ed.undo());
    assert_eq!(ed.doc().slides[0].elements.len(), 3);
}

#[test]
fn editing_main_updates_instance_and_override_sticks() {
    let mut ed = Editor::new(card_doc());
    place(&mut ed);
    // 원본 a 색 바꾸기 → 인스턴스 a 도
    ed.apply(Command::SetStyle {
        element_id: "a".into(),
        style: solid("#ff0000"),
    })
    .unwrap();
    let pa = part_for(&ed, "a");
    assert_eq!(pa.style, solid("#ff0000"));
    // 인스턴스 a 를 직접 바꾸면 재정의
    ed.apply(Command::SetStyle {
        element_id: pa.id.clone(),
        style: solid("#00ff00"),
    })
    .unwrap();
    let pa = part_for(&ed, "a");
    assert_eq!(pa.web.component.as_ref().unwrap().overrides(), &[Override::Style]);
    // 원본을 다시 바꿔도 재정의한 색은 그대로, 크기는 따라간다
    ed.apply(Command::SetStyle {
        element_id: "a".into(),
        style: solid("#0000ff"),
    })
    .unwrap();
    ed.apply(Command::SetFrames {
        frames: vec![(
            "a".into(),
            Frame {
                x: 110.0,
                y: 110.0,
                w: 90.0,
                h: 20.0,
                rotation: 0.0,
            },
        )],
    })
    .unwrap();
    let pa = part_for(&ed, "a");
    assert_eq!(pa.style, solid("#00ff00"));
    assert_eq!(pa.frame.w, 90.0);
    // 재정의 지우기 → 다시 원본 색
    let root = instance_root(&ed);
    ed.apply(Command::ResetOverrides { element_id: root }).unwrap();
    assert_eq!(part_for(&ed, "a").style, solid("#0000ff"));
}

#[test]
fn moving_instance_keeps_overrides_clear_and_parts_follow_main() {
    let mut ed = Editor::new(card_doc());
    let root = place(&mut ed);
    let pa = part_for(&ed, "a");
    // 인스턴스를 부품째 옮긴다 (캔버스처럼): 상대 위치가 같으니 재정의 아님
    ed.apply(Command::SetFrames {
        frames: vec![
            (
                root.clone(),
                Frame {
                    x: 600.0,
                    y: 300.0,
                    w: 200.0,
                    h: 100.0,
                    rotation: 0.0,
                },
            ),
            (
                pa.id.clone(),
                Frame {
                    x: 610.0,
                    y: 310.0,
                    w: 40.0,
                    h: 20.0,
                    rotation: 0.0,
                },
            ),
        ],
    })
    .unwrap();
    assert!(part_for(&ed, "a").web.component.as_ref().unwrap().overrides().is_empty());
    // 맨 위 요소만 옮겨도 부품이 따라온다
    assert_eq!(part_for(&ed, "b").frame.x, 660.0);
}

#[test]
fn adding_and_removing_parts_in_main() {
    let mut ed = Editor::new(card_doc());
    let root = place(&mut ed);
    let slide_id = ed.doc().slides[0].id.clone();
    ed.apply(Command::InsertElement {
        slide_id,
        index: None,
        element: rect("c", 200.0, 120.0),
    })
    .unwrap();
    let Content::Frame(mut fc) = ed.doc().element("m").unwrap().content.clone() else {
        panic!()
    };
    fc.children.push("c".into());
    ed.apply(Command::SetContent {
        element_id: "m".into(),
        content: Content::Frame(fc),
    })
    .unwrap();
    let pc = part_for(&ed, "c");
    assert_eq!((pc.frame.x, pc.frame.y), (600.0, 320.0));
    let Content::Frame(ifc) = &ed.doc().element(&root).unwrap().content else {
        panic!()
    };
    assert_eq!(ifc.children.len(), 3);
    // 원본에서 b 를 지우면 인스턴스의 b 도
    let pb = part_for(&ed, "b").id;
    ed.apply(Command::DeleteElement { element_id: "b".into() }).unwrap();
    assert!(ed.doc().element(&pb).is_none());
    assert!(ed.undo());
    assert!(ed.doc().element(&pb).is_some());
}

#[test]
fn auto_layout_main_lays_out_instance() {
    let mut doc = card_doc();
    if let Content::Frame(fc) = &mut doc.slides[0].elements[0].content {
        fc.layout = AutoLayout {
            mode: LayoutMode::Row,
            gap: 10.0,
            padding: [5.0; 4],
            ..Default::default()
        };
    }
    let mut ed = Editor::new(doc);
    place(&mut ed);
    assert_eq!(part_for(&ed, "a").frame.x, 505.0);
    assert_eq!(part_for(&ed, "b").frame.x, 555.0);
    // 원본 간격을 바꾸면 인스턴스도
    let Content::Frame(mut fc) = ed.doc().element("m").unwrap().content.clone() else {
        panic!()
    };
    fc.layout.gap = 30.0;
    ed.apply(Command::SetContent {
        element_id: "m".into(),
        content: Content::Frame(fc),
    })
    .unwrap();
    assert_eq!(part_for(&ed, "b").frame.x, 575.0);
    // 아무 변화 없는 커맨드에 맞추기 단계가 쌓이지 않는다
    let n = ed.doc().meta.id_counter;
    ed.apply(Command::SetSlideNotes {
        slide_id: ed.doc().slides[0].id.clone(),
        notes: "x".into(),
    })
    .unwrap();
    assert_eq!(ed.doc().meta.id_counter, n);
}

#[test]
fn detach_and_bad_input() {
    let mut ed = Editor::new(card_doc());
    let root = place(&mut ed);
    // 원본이 아닌 것으로는 인스턴스를 만들 수 없다
    let slide_id = ed.doc().slides[0].id.clone();
    assert!(
        ed.apply(Command::InsertInstance {
            slide_id,
            main_id: "a".into(),
            x: 0.0,
            y: 0.0
        })
        .is_err()
    );
    assert!(
        ed.apply(Command::SetComponent {
            element_id: "a".into(),
            component: Some(ComponentRef::Main { name: "  ".into() }),
        })
        .is_err()
    );
    // HTML id 를 바꿔도 연결은 유지된다
    ed.apply(Command::SetWebProps {
        element_id: root.clone(),
        web: WebProps {
            html_id: "hero".into(),
            ..Default::default()
        },
    })
    .unwrap();
    assert!(ed.doc().element(&root).unwrap().web.component.is_some());
    ed.apply(Command::DetachInstance { element_id: root.clone() }).unwrap();
    assert!(
        ed.doc().slides[0]
            .elements
            .iter()
            .filter(|e| e.id != "m")
            .all(|e| e.web.component.is_none())
    );
    // 분리한 뒤에는 원본을 바꿔도 따라가지 않는다
    let n = ed.doc().slides[0].elements.len();
    ed.apply(Command::SetStyle {
        element_id: "a".into(),
        style: solid("#123456"),
    })
    .unwrap();
    assert_eq!(ed.doc().slides[0].elements.len(), n);
    assert!(ed.doc().slides[0].elements.iter().filter(|e| e.style == solid("#123456")).count() == 1);
}

#[test]
fn component_ref_json() {
    let json = r#"{"type":"part","source":"e1","overrides":["style","size"]}"#;
    let c: ComponentRef = serde_json::from_str(json).unwrap();
    assert_eq!(serde_json::to_string(&c).unwrap(), json);
    let m: ComponentRef = serde_json::from_str(r#"{"type":"main","name":"버튼"}"#).unwrap();
    assert!(matches!(m, ComponentRef::Main { .. }));
}
