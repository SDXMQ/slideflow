use std::io::Cursor;

use pretty_assertions::assert_eq;
use slideflow_core::export::html::{self, DataUriResolver, ExportOptions, NoAssets};
use slideflow_core::format::sflow;
use slideflow_core::import;
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Error, MemoryAssets, Presentation, sample};

fn text_el(t: &str) -> Element {
    Element {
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
        content: Content::Text(TextContent {
            paragraphs: vec![Paragraph {
                runs: vec![Run::plain(t)],
                ..Default::default()
            }],
            ..Default::default()
        }),
    }
}

// ---------- 직렬화 ----------

#[test]
fn json_roundtrip() {
    let doc = sample::demo();
    let json = doc.to_json().unwrap();
    assert_eq!(Presentation::from_json(&json).unwrap(), doc);
}

#[test]
fn json_uses_camel_case_and_type_tags() {
    let json = sample::demo().to_json().unwrap();
    assert!(json.contains("\"schemaVersion\": 1"));
    assert!(json.contains("\"type\": \"linearGradient\""));
    assert!(json.contains("\"durationMs\""));
    assert!(json.contains("\"preset\": \"slide-in-up\""));
    assert!(json.contains("\"trigger\": \"after-previous\""));
    assert!(!json.contains("duration_ms"));
}

#[test]
fn newer_schema_is_rejected() {
    let mut v: serde_json::Value = serde_json::from_str(&sample::demo().to_json().unwrap()).unwrap();
    v["meta"]["schemaVersion"] = 99.into();
    assert!(matches!(
        Presentation::from_json(&v.to_string()),
        Err(Error::UnsupportedVersion(99))
    ));
}

// ---------- 커맨드 / Undo ----------

#[test]
fn insert_move_undo_redo() {
    let doc = Presentation::new("t");
    let slide_id = doc.slides[0].id.clone();
    let mut ed = Editor::new(doc.clone());

    ed.apply(Command::InsertElement {
        slide_id: slide_id.clone(),
        index: None,
        element: text_el("안녕"),
    })
    .unwrap();
    let el_id = ed.doc().slides[0].elements[0].id.clone();
    assert!(!el_id.is_empty());

    let moved = Frame {
        x: 500.0,
        y: 400.0,
        w: 300.0,
        h: 100.0,
        rotation: -90.0,
    };
    ed.apply(Command::SetFrames {
        frames: vec![(el_id.clone(), moved)],
    })
    .unwrap();
    let f = ed.doc().element(&el_id).unwrap().frame;
    assert_eq!((f.x, f.y, f.rotation), (500.0, 400.0, 270.0)); // 회전 정규화

    assert!(ed.undo());
    assert_eq!(ed.doc().element(&el_id).unwrap().frame.x, 10.0);
    assert!(ed.undo());
    assert_eq!(ed.doc().slides[0].elements.len(), 0);
    assert!(!ed.undo());
    assert!(ed.redo());
    assert!(ed.redo());
    assert_eq!(ed.doc().element(&el_id).unwrap().frame.x, 500.0);
    assert!(!ed.redo());
}

#[test]
fn every_command_inverse_restores_document() {
    let base = sample::demo();
    let s1 = base.slides[0].id.clone();
    let s2 = base.slides[1].id.clone();
    let e0 = base.slides[0].elements[0].id.clone();
    let e1 = base.slides[0].elements[1].id.clone();
    let e2 = base.slides[0].elements[2].id.clone();
    let cmds = vec![
        Command::InsertSlide {
            index: Some(0),
            slide: Slide::new(String::new()),
        },
        Command::DeleteSlide { slide_id: s2.clone() },
        Command::MoveSlide {
            slide_id: s1.clone(),
            to_index: 1,
        },
        Command::SetSlideBackground {
            slide_id: s1.clone(),
            background: None,
        },
        Command::SetSlideTransition {
            slide_id: s1.clone(),
            transition: Transition {
                kind: TransitionKind::Zoom,
                ..Default::default()
            },
        },
        Command::SetSlideNotes {
            slide_id: s1.clone(),
            notes: "메모".into(),
        },
        Command::InsertElement {
            slide_id: s2.clone(),
            index: Some(0),
            element: text_el("x"),
        },
        Command::DeleteElement { element_id: e0.clone() },
        Command::SetZIndex {
            element_id: e0.clone(),
            index: 99,
        },
        Command::SetStyle {
            element_id: e0.clone(),
            style: Style {
                opacity: 0.5,
                ..Default::default()
            },
        },
        Command::SetEffects {
            element_id: e1.clone(),
            effects: vec![],
        },
        Command::SetAnimations {
            element_id: e1.clone(),
            animations: vec![],
        },
        Command::SetTextContent {
            element_id: e2.clone(),
            content: TextContent::default(),
        },
        Command::Batch {
            commands: vec![
                Command::SetSlideNotes {
                    slide_id: s1.clone(),
                    notes: "a".into(),
                },
                Command::DeleteElement { element_id: e2.clone() },
            ],
        },
    ];
    for cmd in cmds {
        let mut doc = base.clone();
        let label = format!("{cmd:?}");
        let inv = cmd.apply(&mut doc).unwrap_or_else(|e| panic!("{label}: {e}"));
        assert_ne!(doc, base, "{label}: 변경 없음");
        inv.apply(&mut doc).unwrap();
        // id 카운터는 증가할 수 있으므로 비교에서 제외
        doc.meta.id_counter = base.meta.id_counter;
        assert_eq!(doc, base, "{label}: 역 커맨드가 복원하지 못함");
    }
}

#[test]
fn failed_batch_leaves_document_unchanged() {
    let base = sample::demo();
    let mut doc = base.clone();
    let s1 = base.slides[0].id.clone();
    let err = Command::Batch {
        commands: vec![
            Command::SetSlideNotes {
                slide_id: s1,
                notes: "바뀜".into(),
            },
            Command::DeleteElement {
                element_id: "없는-id".into(),
            },
        ],
    }
    .apply(&mut doc);
    assert!(matches!(err, Err(Error::NotFound(_))));
    assert_eq!(doc, base);
}

#[test]
fn cannot_delete_last_slide_and_text_cmd_needs_text() {
    let mut doc = Presentation::new("t");
    let id = doc.slides[0].id.clone();
    assert!(Command::DeleteSlide { slide_id: id }.apply(&mut doc).is_err());

    let mut demo = sample::demo();
    let shape = demo.slides[0].elements[0].id.clone();
    assert!(
        Command::SetTextContent {
            element_id: shape,
            content: TextContent::default()
        }
        .apply(&mut demo)
        .is_err()
    );
}

#[test]
fn command_json_shape_for_ipc() {
    let cmd = Command::SetFrames {
        frames: vec![(
            "e1".into(),
            Frame {
                x: 1.0,
                y: 2.0,
                w: 3.0,
                h: 4.0,
                rotation: 0.0,
            },
        )],
    };
    let json = serde_json::to_string(&cmd).unwrap();
    assert_eq!(
        json,
        r#"{"type":"setFrames","frames":[["e1",{"x":1.0,"y":2.0,"w":3.0,"h":4.0,"rotation":0.0}]]}"#
    );
    let back: Command = serde_json::from_str(r#"{"type":"deleteElement","elementId":"e3"}"#).unwrap();
    assert_eq!(back, Command::DeleteElement { element_id: "e3".into() });
}

#[test]
fn dirty_tracking() {
    let mut ed = Editor::new(Presentation::new("t"));
    assert!(!ed.is_dirty());
    let sid = ed.doc().slides[0].id.clone();
    ed.apply(Command::SetSlideNotes {
        slide_id: sid,
        notes: "n".into(),
    })
    .unwrap();
    assert!(ed.is_dirty());
    ed.mark_saved();
    assert!(!ed.is_dirty());
}

// ---------- HTML 내보내기 / 가져오기 ----------

#[test]
fn export_follows_dom_contract() {
    let doc = sample::demo();
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(out.starts_with("<!DOCTYPE html>"));
    assert!(out.contains(r#"<div class="sf-deck" data-width="1920" data-height="1080">"#));
    // 런타임 주석에도 예시 마크업이 있으므로 덱 본문만 센다.
    let body = out
        .split("<div class=\"sf-deck\"")
        .nth(1)
        .unwrap()
        .split("<script id=\"slideflow-source\"")
        .next()
        .unwrap();
    assert_eq!(body.matches("<section class=\"sf-slide\"").count(), 2);
    assert!(out.contains(r#"data-transition="slide" data-transition-duration="600""#));
    assert!(out.contains(r#"class="sf-el sf-shape sf-fx-glass""#));
    assert!(out.contains(r#"class="sf-el sf-text sf-fx-gradient-text""#));
    assert!(out.contains(r#"data-anim="zoom-in" data-anim-trigger="after-previous""#));
    assert!(out.contains(r#"data-anim-order="0""#));
    assert!(out.contains(r#"<aside class="sf-notes" hidden>"#));
    assert!(out.contains(r#"<script id="slideflow-source" type="application/json">"#));
    assert!(out.contains("pretendard"));
    assert!(out.contains("<ul><li"));
}

#[test]
fn export_escapes_user_text() {
    let mut doc = Presentation::new("<title>");
    let sid = doc.slides[0].id.clone();
    Command::InsertElement {
        slide_id: sid,
        index: None,
        element: text_el("</script><script>alert(1)</script>"),
    }
    .apply(&mut doc)
    .unwrap();
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(!out.contains("<script>alert(1)"));
    assert!(out.contains("&lt;/script&gt;&lt;script&gt;alert(1)"));
    // 소스 JSON 안에서도 </script 가 그대로 나오면 안 됨
    let src = import::html::extract_source(&out).unwrap();
    assert!(!src.contains("</"));
    assert!(out.contains("<title>&lt;title&gt;</title>"));
}

#[test]
fn html_roundtrip_restores_document_and_assets() {
    let mut doc = sample::demo();
    let png: Vec<u8> = vec![0x89, b'P', b'N', b'G', 1, 2, 3, 4, 5];
    doc.assets.push(Asset {
        id: "a1".into(),
        kind: AssetKind::Image,
        path: "assets/a1.png".into(),
        mime: "image/png".into(),
        hash: String::new(),
        width: Some(10),
        height: Some(10),
    });
    let sid = doc.slides[1].id.clone();
    Command::InsertElement {
        slide_id: sid,
        index: None,
        element: Element {
            id: String::new(),
            frame: Frame {
                x: 0.0,
                y: 0.0,
                w: 10.0,
                h: 10.0,
                rotation: 0.0,
            },
            style: Style::default(),
            effects: vec![],
            animations: vec![],
            content: Content::Image {
                asset_id: "a1".into(),
                alt: "로고".into(),
            },
        },
    }
    .apply(&mut doc)
    .unwrap();
    let mut assets = MemoryAssets::default();
    assets.insert("assets/a1.png", png.clone());

    let out = html::render_deck(&doc, &DataUriResolver(&assets), &ExportOptions::default());
    assert!(out.contains("data:image/png;base64,"));
    let (back, back_assets) = import::html::import(&out).unwrap();
    assert_eq!(back, doc);
    assert_eq!(back_assets, assets);
}

#[test]
fn import_rejects_plain_html() {
    assert!(import::html::import("<html><body>hi</body></html>").is_err());
}

#[test]
fn slide_fragment_matches_deck_markup() {
    let doc = sample::demo();
    let frag = html::render_slide_fragment(&doc, &doc.slides[0].id, &NoAssets).unwrap();
    let deck = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(deck.contains(&frag));
    assert!(html::render_slide_fragment(&doc, "nope", &NoAssets).is_none());
}

// ---------- .sflow ----------

#[test]
fn sflow_roundtrip() {
    let mut doc = sample::demo();
    doc.assets.push(Asset {
        id: "a1".into(),
        kind: AssetKind::Image,
        path: "assets/a1.bin".into(),
        mime: "application/octet-stream".into(),
        hash: String::new(),
        width: None,
        height: None,
    });
    let mut assets = MemoryAssets::default();
    assets.insert("assets/a1.bin", vec![7; 1000]);
    let mut buf = Cursor::new(Vec::new());
    sflow::save(&mut buf, &doc, &assets).unwrap();
    buf.set_position(0);
    let (back, back_assets) = sflow::load(buf).unwrap();
    assert_eq!(back, doc);
    assert_eq!(back_assets, assets);
}

#[test]
fn sflow_rejects_path_traversal_and_missing_assets() {
    let mut doc = sample::demo();
    doc.assets.push(Asset {
        id: "a1".into(),
        kind: AssetKind::Image,
        path: "assets/../../evil".into(),
        mime: "x".into(),
        hash: String::new(),
        width: None,
        height: None,
    });
    let mut assets = MemoryAssets::default();
    assets.insert("assets/../../evil", vec![1]);
    assert!(sflow::save(Cursor::new(Vec::new()), &doc, &assets).is_err());
    assert!(matches!(
        sflow::save(Cursor::new(Vec::new()), &doc, &MemoryAssets::default()),
        Err(Error::MissingAsset(_))
    ));
}

#[test]
fn footer_commands_undo_and_registered_assets_save() {
    let mut ed = Editor::new(sample::demo());
    let before = ed.doc().clone();
    let sid = before.slides[0].id.clone();
    let footer = Footer {
        show_slide_number: true,
        ..Footer::default()
    };
    ed.apply(Command::Batch {
        commands: vec![
            Command::SetDeckFooter {
                footer: Some(footer.clone()),
            },
            Command::SetSlideFooter {
                slide_id: sid.clone(),
                footer: Some(Footer::default()),
            },
        ],
    })
    .unwrap();
    assert_eq!(ed.doc().footer, Some(footer));
    assert_eq!(ed.doc().slides[0].footer, Some(Footer::default()));
    assert!(ed.undo());
    assert_eq!(ed.doc(), &before);

    // 에셋 등록은 Undo 기록 없이 문서에 남고, .sflow 저장·로드로 보존된다
    let mut store = MemoryAssets::default();
    let asset = ed
        .mutate_untracked(|doc| slideflow_core::assets::register_asset(doc, &mut store, AssetKind::Audio, "audio/mpeg", vec![7, 8], None));
    assert!(ed.is_dirty());
    let mut buf = Cursor::new(Vec::new());
    sflow::save(&mut buf, ed.doc(), &store).unwrap();
    buf.set_position(0);
    let (back, back_assets) = sflow::load(buf).unwrap();
    assert_eq!(back.asset(&asset.id).map(|a| a.kind), Some(AssetKind::Audio));
    assert_eq!(back_assets, store);
}
