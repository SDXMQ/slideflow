//! 프론트엔드 모드 웹 속성: HTML id·클래스·요소 CSS, 문서 스타일시트.

use slideflow_core::export::html::{ExportOptions, NoAssets, render_deck};
use slideflow_core::export::site::render_site;
use slideflow_core::model::*;
use slideflow_core::{Command, MemoryAssets, sample};

fn first_el(doc: &Presentation) -> (String, String) {
    let s = &doc.slides[0];
    (s.elements[0].id.clone(), s.elements[1].id.clone())
}

fn web(id: &str, classes: &[&str], css: &str) -> WebProps {
    WebProps {
        html_id: id.into(),
        classes: classes.iter().map(|c| c.to_string()).collect(),
        css: css.into(),
        ..Default::default()
    }
}

#[test]
fn web_props_render_in_html_and_undo() {
    let mut doc = sample::demo();
    let (e1, _) = first_el(&doc);
    let inv = Command::SetWebProps {
        element_id: e1.clone(),
        web: web(" hero ", &["card is-big", "card"], "border-radius: 12px; cursor: pointer;"),
    }
    .apply(&mut doc)
    .unwrap();
    let el = &doc.slides[0].elements[0];
    assert_eq!(el.web.html_id, "hero");
    assert_eq!(el.web.classes, vec!["card", "is-big"]);

    let html = render_deck(&doc, &NoAssets, &ExportOptions::default());
    let tag_start = html.find(&format!("data-el-id=\"{e1}\"")).unwrap();
    let open = &html[html[..tag_start].rfind("<div").unwrap()..];
    let open = &open[..open.find('>').unwrap()];
    assert!(open.contains(" id=\"hero\""), "{open}");
    assert!(open.contains(" card is-big\""), "{open}");
    assert!(open.contains("border-radius: 12px; cursor: pointer;\""), "{open}");

    // 파일 저장·열기 왕복
    let json = serde_json::to_string(&doc).unwrap();
    assert!(json.contains("\"htmlId\":\"hero\""));
    let back: Presentation = serde_json::from_str(&json).unwrap();
    assert_eq!(back.slides[0].elements[0].web, el.web);

    inv.apply(&mut doc).unwrap();
    assert!(doc.slides[0].elements[0].web.is_empty());
    assert!(!serde_json::to_string(&doc).unwrap().contains("\"web\""));
}

#[test]
fn rejects_bad_names_and_duplicate_ids() {
    let mut doc = sample::demo();
    let (e1, e2) = first_el(&doc);
    for bad in [
        web("1st", &[], ""),
        web("a b", &[], ""),
        web("", &["sf-el"], ""),
        web("", &["ok", "x\"y"], ""),
    ] {
        assert!(
            Command::SetWebProps {
                element_id: e1.clone(),
                web: bad.clone()
            }
            .apply(&mut doc)
            .is_err(),
            "{bad:?}"
        );
    }
    Command::SetWebProps {
        element_id: e1.clone(),
        web: web("hero", &[], ""),
    }
    .apply(&mut doc)
    .unwrap();
    assert!(
        Command::SetWebProps {
            element_id: e2,
            web: web("hero", &[], "")
        }
        .apply(&mut doc)
        .is_err()
    );
    // 자기 자신에게 같은 id 를 다시 주는 건 괜찮다.
    Command::SetWebProps {
        element_id: e1,
        web: web("hero", &["x"], ""),
    }
    .apply(&mut doc)
    .unwrap();
}

#[test]
fn stylesheet_goes_to_html_and_zip() {
    let mut doc = sample::demo();
    let (e1, _) = first_el(&doc);
    Command::SetWebProps {
        element_id: e1.clone(),
        web: web("", &[], "outline: 2px solid red;"),
    }
    .apply(&mut doc)
    .unwrap();
    let inv = Command::SetStylesheet {
        stylesheet: ".card { color: red; }\n/* </STYLE><script>x</script> */".into(),
    }
    .apply(&mut doc)
    .unwrap();

    let html = render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(html.contains(".card { color: red; }"));
    assert!(
        !html.to_ascii_lowercase().contains("</style><script>"),
        "스타일 닫는 태그가 깨져야 함"
    );

    let files = render_site(&doc, &MemoryAssets::default(), &ExportOptions::default());
    let css = files.iter().find(|f| f.path == "css/style.css").unwrap();
    let css = String::from_utf8(css.bytes.clone()).unwrap();
    assert!(css.contains("/* 문서 스타일시트 */\n.card { color: red; }"));
    let rule = css.find(&format!(".sf-el[data-el-id=\"{e1}\"]")).unwrap();
    assert!(css[rule..].split('}').next().unwrap().contains("outline: 2px solid red"));

    inv.apply(&mut doc).unwrap();
    assert!(doc.stylesheet.is_empty());
    assert!(
        Command::SetStylesheet {
            stylesheet: "a".repeat(STYLESHEET_MAX + 1)
        }
        .apply(&mut doc)
        .is_err()
    );
}
