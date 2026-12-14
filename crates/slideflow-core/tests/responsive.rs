//! 반응형 중단점: 검사, 재정의 명령과 Undo, 에디터 미리보기 규칙, @media 내보내기.

use slideflow_core::export::html::{ExportOptions, NoAssets, render_deck, render_slide_fragment};
use slideflow_core::model::*;
use slideflow_core::responsive::{default_breakpoint, effective_frame};
use slideflow_core::{Command, Editor, Presentation};

fn rect(id: &str, x: f32) -> Element {
    Element {
        id: id.into(),
        frame: Frame {
            x,
            y: 10.0,
            w: 100.0,
            h: 50.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content: Content::Shape {
            shape: ShapeKind::Rect,
            adjust: vec![],
            flip_h: false,
            flip_v: false,
        },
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

fn editor() -> Editor {
    let mut doc = Presentation::new("t");
    doc.slides[0].elements = vec![rect("e1", 0.0), rect("e2", 200.0)];
    let mut ed = Editor::new(doc);
    ed.apply(Command::SetBreakpoints {
        breakpoints: vec![
            default_breakpoint(BreakpointKind::Mobile),
            default_breakpoint(BreakpointKind::Tablet),
        ],
    })
    .unwrap();
    ed
}

fn f(x: f32) -> Frame {
    Frame {
        x,
        y: 0.0,
        w: 300.0,
        h: 40.0,
        rotation: 0.0,
    }
}

#[test]
fn validates_breakpoints() {
    let mut ed = Editor::new(Presentation::new("t"));
    let mut t = default_breakpoint(BreakpointKind::Tablet);
    t.max_width = 500;
    for bad in [
        vec![
            default_breakpoint(BreakpointKind::Tablet),
            default_breakpoint(BreakpointKind::Tablet),
        ],
        vec![t, default_breakpoint(BreakpointKind::Mobile)],
        vec![Breakpoint {
            width: 10.0,
            ..default_breakpoint(BreakpointKind::Mobile)
        }],
    ] {
        assert!(ed.apply(Command::SetBreakpoints { breakpoints: bad }).is_err());
    }
    // 순서는 태블릿 → 모바일로 맞춰진다
    let ed = editor();
    let kinds: Vec<_> = ed.doc().breakpoints.iter().map(|b| b.kind).collect();
    assert_eq!(kinds, [BreakpointKind::Tablet, BreakpointKind::Mobile]);
}

#[test]
fn breakpoint_frames_cascade_and_undo() {
    let mut ed = editor();
    ed.apply(Command::SetResponsiveFrames {
        breakpoint: BreakpointKind::Tablet,
        frames: vec![("e1".into(), f(5.0))],
    })
    .unwrap();
    let doc = ed.doc();
    let e1 = doc.element("e1").unwrap();
    assert_eq!(e1.frame.x, 0.0, "데스크톱 frame 은 그대로");
    assert_eq!(effective_frame(doc, e1, BreakpointKind::Tablet).x, 5.0);
    // 모바일은 태블릿 재정의를 이어받는다
    assert_eq!(effective_frame(doc, e1, BreakpointKind::Mobile).x, 5.0);

    ed.apply(Command::SetResponsiveFrames {
        breakpoint: BreakpointKind::Mobile,
        frames: vec![("e1".into(), f(7.0))],
    })
    .unwrap();
    assert_eq!(
        effective_frame(ed.doc(), ed.doc().element("e1").unwrap(), BreakpointKind::Mobile).x,
        7.0
    );
    ed.undo();
    ed.undo();
    assert!(ed.doc().element("e1").unwrap().web.responsive.is_empty());
}

#[test]
fn set_web_props_keeps_responsive() {
    let mut ed = editor();
    ed.apply(Command::SetResponsive {
        element_id: "e2".into(),
        responsive: vec![ResponsiveStyle {
            breakpoint: BreakpointKind::Mobile,
            frame: None,
            hidden: true,
            css: "font-size: 12px".into(),
        }],
    })
    .unwrap();
    ed.apply(Command::SetWebProps {
        element_id: "e2".into(),
        web: WebProps {
            classes: vec!["card".into()],
            ..Default::default()
        },
    })
    .unwrap();
    assert_eq!(ed.doc().element("e2").unwrap().web.responsive.len(), 1);
}

#[test]
fn renders_scoped_preview_and_media_queries() {
    let mut ed = editor();
    ed.apply(Command::SetResponsiveFrames {
        breakpoint: BreakpointKind::Mobile,
        frames: vec![("e1".into(), f(7.0))],
    })
    .unwrap();
    ed.apply(Command::SetResponsive {
        element_id: "e2".into(),
        responsive: vec![ResponsiveStyle {
            breakpoint: BreakpointKind::Tablet,
            frame: None,
            hidden: true,
            css: "color: red; }</style><script>".into(),
        }],
    })
    .unwrap();
    let doc = ed.doc();
    let frag = render_slide_fragment(doc, &doc.slides[0].id, &NoAssets).unwrap();
    assert!(
        frag.contains(".sf-bp-mobile .sf-el[data-el-id=\"e1\"]{left:7px !important;"),
        "{frag}"
    );
    assert!(
        frag.contains(".sf-bp-tablet .sf-el[data-el-id=\"e2\"]{display:none !important;color: red !important;}"),
        "{frag}"
    );
    assert!(!frag.contains("@media"), "에디터 조각에는 화면 너비 조건이 없다: {frag}");
    assert!(!frag.contains("<script>"), "{frag}");

    let html = render_deck(doc, &NoAssets, &ExportOptions::default());
    assert!(html.contains("@media (max-width:640px){"), "{html}");
    assert!(html.contains("@media (max-width:1024px){"), "{html}");
    // 태블릿 규칙이 먼저 (모바일이 덮는다)
    assert!(html.find("max-width:1024px").unwrap() < html.find("max-width:640px").unwrap());
    assert!(html.contains("data-breakpoints=\"[{&quot;name&quot;:&quot;tablet&quot;"), "{html}");
}

#[test]
fn site_export_moves_media_into_stylesheet() {
    let mut ed = editor();
    ed.apply(Command::SetResponsiveFrames {
        breakpoint: BreakpointKind::Mobile,
        frames: vec![("e1".into(), f(7.0))],
    })
    .unwrap();
    let store = slideflow_core::assets::MemoryAssets(Default::default());
    let files = slideflow_core::export::site::render_site(ed.doc(), &store, &ExportOptions::default());
    let text = |p: &str| String::from_utf8(files.iter().find(|f| f.path == p).unwrap().bytes.clone()).unwrap();
    let css = text("css/style.css");
    assert!(
        css.contains("@media (max-width:640px){\n.sf-el[data-el-id=\"e1\"]{left:7px !important;"),
        "{css}"
    );
    let html = text("index.html");
    assert!(!html.contains("@media"), "{html}");
    assert!(html.contains("data-breakpoints="), "{html}");
}
