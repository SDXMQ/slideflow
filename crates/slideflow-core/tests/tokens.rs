//! 디자인 토큰: 검사, CSS 변수 렌더링, 간격 연결, 지우기·이름 바꾸기와 Undo, zip 내보내기.

use slideflow_core::export::html::{ExportOptions, NoAssets, render_deck, render_slide_fragment};
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Presentation};

fn el(id: &str, content: Content, style: Style) -> Element {
    Element {
        id: id.into(),
        frame: Frame {
            x: 0.0,
            y: 0.0,
            w: 100.0,
            h: 50.0,
            rotation: 0.0,
        },
        style,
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

fn rect(id: &str, fill: &str) -> Element {
    el(
        id,
        Content::Shape {
            shape: ShapeKind::Rect,
            adjust: vec![],
            flip_h: false,
            flip_v: false,
        },
        Style {
            fill: Fill::Solid { color: fill.into() },
            ..Default::default()
        },
    )
}

fn tok(name: &str, kind: TokenKind, value: &str) -> DesignToken {
    DesignToken {
        name: name.into(),
        kind,
        value: value.into(),
    }
}

fn editor(elements: Vec<Element>, tokens: Vec<DesignToken>) -> Editor {
    let mut doc = Presentation::new("t");
    doc.slides[0].elements = elements;
    let mut ed = Editor::new(doc);
    ed.apply(Command::SetTokens { tokens, renames: vec![] }).unwrap();
    ed
}

fn fill_of(doc: &Presentation, id: &str) -> String {
    match &doc.element(id).unwrap().style.fill {
        Fill::Solid { color } => color.clone(),
        f => panic!("{f:?}"),
    }
}

#[test]
fn rejects_bad_tokens() {
    let mut ed = Editor::new(Presentation::new("t"));
    for bad in [
        vec![tok("1abc", TokenKind::Color, "#fff")],
        vec![tok("sf-x", TokenKind::Color, "#fff")],
        vec![tok("a", TokenKind::Color, "#fff"), tok("a", TokenKind::Spacing, "4")],
        vec![tok("a", TokenKind::Color, "red;x:y")],
        vec![tok("a", TokenKind::Color, "var(--b)")],
        vec![tok("a", TokenKind::Font, "A'B")],
        vec![tok("a", TokenKind::Spacing, "-1")],
        vec![tok("a", TokenKind::Spacing, "abc")],
    ] {
        assert!(
            ed.apply(Command::SetTokens {
                tokens: bad.clone(),
                renames: vec![]
            })
            .is_err(),
            "{bad:?}"
        );
    }
    assert!(ed.doc().tokens.is_empty());
}

#[test]
fn renders_css_variables_and_resolves_svg_attributes() {
    let ed = editor(
        vec![rect("e1", "var(--brand)")],
        vec![tok("brand", TokenKind::Color, "#ff0066"), tok("body", TokenKind::Font, "Noto Sans")],
    );
    let doc = ed.doc();
    let html = render_slide_fragment(doc, &doc.slides[0].id, &NoAssets).unwrap();
    assert!(html.contains("--brand:#ff0066;"), "{html}");
    assert!(
        html.contains("--body:&#39;Noto Sans&#39;;") || html.contains("--body:'Noto Sans';"),
        "{html}"
    );
    // SVG 속성에는 변수가 남지 않는다
    assert!(!html.contains("fill=\"var(--"), "{html}");
    assert!(html.contains("#ff0066"), "{html}");
}

#[test]
fn spacing_token_drives_auto_layout_and_exports_var() {
    let mut f = el(
        "f",
        Content::Frame(FrameContent {
            layout: AutoLayout {
                mode: LayoutMode::Row,
                gap: 4.0,
                tokens: LayoutTokens {
                    gap: "space".into(),
                    ..Default::default()
                },
                ..Default::default()
            },
            children: vec!["a".into(), "b".into()],
            clip: false,
        }),
        Style::default(),
    );
    f.frame.w = 400.0;
    let mut ed = editor(
        vec![f, rect("a", "#000"), rect("b", "#000")],
        vec![tok("space", TokenKind::Spacing, "24")],
    );
    let gap = |ed: &Editor| match &ed.doc().element("f").unwrap().content {
        Content::Frame(fc) => fc.layout.gap,
        _ => unreachable!(),
    };
    assert_eq!(gap(&ed), 24.0);
    let bx = ed.doc().element("b").unwrap().frame.x;
    let ax = ed.doc().element("a").unwrap().frame.x;
    assert_eq!(bx - ax, 124.0);

    // 토큰 값을 바꾸면 따라 바뀌고, Undo 로 돌아온다
    ed.apply(Command::SetTokens {
        tokens: vec![tok("space", TokenKind::Spacing, "10")],
        renames: vec![],
    })
    .unwrap();
    assert_eq!(gap(&ed), 10.0);
    ed.undo();
    assert_eq!(gap(&ed), 24.0);

    let html = render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(html.contains("var(--space)"), "{html}");
}

#[test]
fn delete_and_rename_rewrite_references_with_undo() {
    let mut ed = editor(
        vec![rect("e1", "var(--brand)"), rect("e2", "var(--accent)")],
        vec![
            tok("brand", TokenKind::Color, "#112233"),
            tok("accent", TokenKind::Color, "#445566"),
        ],
    );
    // brand 이름을 primary 로, accent 는 지움
    ed.apply(Command::SetTokens {
        tokens: vec![tok("primary", TokenKind::Color, "#112233")],
        renames: vec![("brand".into(), "primary".into())],
    })
    .unwrap();
    assert_eq!(fill_of(ed.doc(), "e1"), "var(--primary)");
    assert_eq!(fill_of(ed.doc(), "e2"), "#445566");

    ed.undo();
    assert_eq!(fill_of(ed.doc(), "e1"), "var(--brand)");
    assert_eq!(fill_of(ed.doc(), "e2"), "var(--accent)");
    assert_eq!(ed.doc().tokens.len(), 2);

    ed.redo();
    assert_eq!(fill_of(ed.doc(), "e1"), "var(--primary)");
    assert_eq!(fill_of(ed.doc(), "e2"), "#445566");
}

#[test]
fn site_export_puts_tokens_in_root() {
    let ed = editor(vec![rect("e1", "var(--brand)")], vec![tok("brand", TokenKind::Color, "#123456")]);
    let store = slideflow_core::assets::MemoryAssets(Default::default());
    let files = slideflow_core::export::site::render_site(ed.doc(), &store, &ExportOptions::default());
    let text = |p: &str| String::from_utf8(files.iter().find(|f| f.path == p).unwrap().bytes.clone()).unwrap();
    let css = text("css/style.css");
    assert!(css.contains(":root{--brand:#123456;}"), "{css}");
    let html = text("index.html");
    assert!(!html.contains("--brand"), "{html}");
}
