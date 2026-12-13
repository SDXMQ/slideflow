//! 인터랙션 (프론트엔드 모드): 상태 스타일, 스크립트 동작, 사용자 스크립트 내보내기.

use slideflow_core::export::html::{ExportOptions, NoAssets, render_deck};
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Presentation};

fn rect(id: &str) -> Element {
    Element {
        id: id.into(),
        frame: Frame {
            x: 0.0,
            y: 0.0,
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
    doc.slides[0].elements = vec![rect("e1")];
    Editor::new(doc)
}

fn site(doc: &Presentation) -> Vec<slideflow_core::export::site::SiteFile> {
    let store = slideflow_core::assets::MemoryAssets(Default::default());
    slideflow_core::export::site::render_site(doc, &store, &ExportOptions::default())
}

fn text(files: &[slideflow_core::export::site::SiteFile], p: &str) -> Option<String> {
    files
        .iter()
        .find(|f| f.path == p)
        .map(|f| String::from_utf8(f.bytes.clone()).unwrap())
}

#[test]
fn state_styles_become_hover_and_active_rules() {
    let mut ed = editor();
    let web = WebProps {
        hover_css: " transform: scale(1.05); background:{evil} ; color: red ".into(),
        active_css: "opacity: .8".into(),
        ..Default::default()
    };
    ed.apply(Command::SetWebProps {
        element_id: "e1".into(),
        web,
    })
    .unwrap();
    let html = render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(html.contains("<style data-sf-states>"), "{html}");
    assert!(html.contains(
        ".sf-el[data-el-id=\"e1\"]:hover,.sf-el[data-el-id=\"e1\"]:focus-visible{transform: scale(1.05) !important;color: red !important;}"
    ));
    assert!(html.contains(".sf-el[data-el-id=\"e1\"]:active{opacity: .8 !important;}"));
    let states = &html[html.find("<style data-sf-states>").unwrap()..];
    assert!(!states[..states.find("</style>").unwrap()].contains("evil"));

    // zip: 상태 규칙은 style.css 로, index.html 에는 없다
    let files = site(ed.doc());
    let css = text(&files, "css/style.css").unwrap();
    assert!(css.contains("/* 상태 (마우스 올림·누름) */"), "{css}");
    assert!(css.contains(":active{opacity: .8 !important;}"));
    assert!(!text(&files, "index.html").unwrap().contains("data-sf-states"));

    // 요소 속성 저장은 상태 CSS 를 그대로 둔다 (UI 가 web 전체를 보냄) + Undo
    ed.undo();
    assert!(ed.doc().slides[0].elements[0].web.hover_css.is_empty());
}

#[test]
fn script_action_is_validated_and_exported() {
    let mut ed = editor();
    let bad = Command::SetInteractions {
        element_id: "e1".into(),
        interactions: vec![Interaction {
            trigger: InteractionTrigger::Click,
            action: InteractionAction::Script { name: "alert(1)".into() },
        }],
        start_hidden: false,
    };
    ed.apply(bad).ok();
    let html = render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(!html.contains("alert(1)"), "잘못된 이름은 내보내지 않는다");

    ed.apply(Command::SetInteractions {
        element_id: "e1".into(),
        interactions: vec![Interaction {
            trigger: InteractionTrigger::Click,
            action: InteractionAction::Script { name: "openMenu".into() },
        }],
        start_hidden: false,
    })
    .unwrap();
    let html = render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(html.contains("&quot;script&quot;"), "{html}");
    assert!(html.contains("openMenu"));
}

#[test]
fn user_script_goes_to_separate_file() {
    let mut ed = editor();
    let js = "SlideFlow.on('openMenu', function (el) { el.classList.toggle('open'); });\n// </script> 안전";
    ed.apply(Command::SetScript { script: js.into() }).unwrap();

    let files = site(ed.doc());
    let app = text(&files, "js/app.js").unwrap();
    assert!(app.contains("SlideFlow.on('openMenu'"));
    let index = text(&files, "index.html").unwrap();
    let rt = index.find("js/slideflow.js").unwrap();
    let user = index.find("<script src=\"js/app.js\"></script>").unwrap();
    assert!(user > rt, "사용자 스크립트는 런타임 다음");
    assert!(!index.contains("openMenu"));

    // 단일 HTML 에는 인라인으로, </script 는 깨뜨린다
    let html = render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(html.contains("el.classList.toggle('open')"));
    assert!(html.contains("<\\/script> 안전"));

    // 너무 긴 스크립트는 거절, Undo 로 원래대로
    assert!(
        ed.apply(Command::SetScript {
            script: "x".repeat(SCRIPT_MAX + 1)
        })
        .is_err()
    );
    ed.undo();
    assert!(ed.doc().script.is_empty());
    assert!(text(&site(ed.doc()), "js/app.js").is_none());
}
