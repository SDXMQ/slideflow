use std::io::Cursor;

use pretty_assertions::assert_eq;
use slideflow_core::command::ResizeMode;
use slideflow_core::export::html::{self, DataUriResolver, ExportOptions, NoAssets};
use slideflow_core::format::sflow;
use slideflow_core::import;
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Error, MemoryAssets, Presentation, sample};

fn text_el(t: &str) -> Element {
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
        content: Content::Text(TextContent {
            paragraphs: vec![Paragraph {
                runs: vec![Run::plain(t)],
                ..Default::default()
            }],
            ..Default::default()
        }),
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        name: None,
        hidden: false,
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
    assert!(json.contains(&format!("\"schemaVersion\": {SCHEMA_VERSION}")));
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

#[test]
fn v1_document_migrates_to_v2() {
    let demo_v1 = include_str!("../../../samples/demo.json");
    let doc = Presentation::from_json(demo_v1).unwrap();
    assert_eq!(doc.meta.schema_version, SCHEMA_VERSION);
    assert!(!doc.slides.is_empty());

    let mut v: serde_json::Value = serde_json::from_str(&Presentation::new("v1").to_json().unwrap()).unwrap();
    v["meta"]["schemaVersion"] = 1.into();
    let migrated = Presentation::from_json(&v.to_string()).unwrap();
    assert_eq!(migrated.meta.schema_version, 2);
}

#[test]
fn min_reader_version_controls_forward_compatibility() {
    let base: serde_json::Value = serde_json::from_str(&Presentation::new("t").to_json().unwrap()).unwrap();

    // 미래 버전이지만 minReaderVersion 이 2 이하면 현재 앱에서 읽을 수 있다
    let mut compat = base.clone();
    compat["meta"]["schemaVersion"] = 99.into();
    compat["meta"]["minReaderVersion"] = 2.into();
    let doc = Presentation::from_json(&compat.to_string()).unwrap();
    assert_eq!(doc.meta.schema_version, 99);
    assert_eq!(doc.meta.min_reader_version, Some(2));

    // 현재 버전 번호라도 minReaderVersion 이 더 높으면 거부한다
    let mut too_new = base.clone();
    too_new["meta"]["minReaderVersion"] = 99.into();
    assert!(matches!(
        Presentation::from_json(&too_new.to_string()),
        Err(Error::UnsupportedVersion(99))
    ));

    // 0 버전은 잘못된 입력
    let mut zero = base;
    zero["meta"]["schemaVersion"] = 0.into();
    assert!(matches!(Presentation::from_json(&zero.to_string()), Err(Error::Invalid(_))));
}

#[test]
fn required_reader_version_tracks_v2_features() {
    let mut doc = Presentation::new("plain");
    assert_eq!(doc.required_reader_version(), 1);
    doc.stylesheet = ".a { color: red; }".into();
    assert_eq!(doc.required_reader_version(), 2);
}

// ---------- 커맨드 / Undo ----------

#[test]
fn insert_move_undo_redo() {
    let doc = Presentation::new("t");
    let slide_id = doc.slides[0].id.clone();
    let mut ed = Editor::new(doc);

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
        Command::SetDocMeta {
            title: Some("새 제목".into()),
            lang: Some("en-US".into()),
        },
        Command::SetElementName {
            element_id: e0.clone(),
            name: Some("배경 도형".into()),
        },
        Command::SetElementHidden {
            element_id: e0.clone(),
            hidden: true,
        },
        Command::ConvertContent {
            element_id: e2.clone(),
            content: Content::Diagram(DiagramContent {
                layout: DiagramLayout::Process,
                items: vec![DiagramItem {
                    text: "단계 1".into(),
                    level: 0,
                }],
                palette: DiagramPalette::Accent,
                color: None,
                font_size: None,
            }),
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
    assert!(out.contains(r#"<div class="sf-deck" data-width="1920" data-height="1080""#));
    assert!(out.contains(r#"role="region" aria-roledescription="presentation""#));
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
            lock_aspect: false,
            locked: false,
            web: Default::default(),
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
                crop: Default::default(),
                mask: None,
                decorative: false,
            },
            interactions: vec![],
            start_hidden: false,
            anchor: None,
            placeholder: None,
            name: None,
            hidden: false,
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

// ---------- 디자인·전환·애니메이션·쇼 ----------

fn anim_of(preset: AnimPreset, trigger: AnimTrigger, order: u32) -> Animation {
    Animation {
        preset,
        trigger,
        delay_ms: 0,
        duration_ms: 500,
        easing: Easing::EaseOut,
        order,
        to: None,
        color: None,
        amount: None,
        sequence: Default::default(),
        bookmark_trigger: None,
        sound: TransitionSound::None,
        reverse_order: false,
        more: Default::default(),
    }
}

#[test]
fn new_fields_default_for_old_documents() {
    let t: Transition = serde_json::from_str(r#"{"kind":"fade","durationMs":400}"#).unwrap();
    assert_eq!(t.direction, TransitionDirection::FromRight);
    assert_eq!(t.sound, TransitionSound::None);
    assert!(t.advance_on_click);
    assert_eq!(t.advance_after_ms, None);
    let s: Slide = serde_json::from_str(r#"{"id":"s1"}"#).unwrap();
    assert!(!s.hidden);
    let a: Animation = serde_json::from_str(r#"{"preset":"fade-in","trigger":"on-click","durationMs":500}"#).unwrap();
    assert_eq!(a.order, 0);
    // 기존 문서 JSON (show·theme.name 없음) 도 열린다
    let mut v: serde_json::Value = serde_json::from_str(&sample::demo().to_json().unwrap()).unwrap();
    v.as_object_mut().unwrap().remove("show");
    let doc = Presentation::from_json(&v.to_string()).unwrap();
    assert!(!doc.show.loop_until_esc);
    assert_eq!(doc.theme.name, "");
}

#[test]
fn new_enum_values_serialize_kebab_case() {
    let t = Transition {
        kind: TransitionKind::Wipe,
        direction: TransitionDirection::FromTop,
        sound: TransitionSound::Chime,
        advance_on_click: false,
        advance_after_ms: Some(3000),
        ..Default::default()
    };
    let json = serde_json::to_string(&t).unwrap();
    assert!(json.contains(r#""kind":"wipe""#));
    assert!(json.contains(r#""direction":"from-top""#));
    assert!(json.contains(r#""sound":"chime""#));
    assert!(json.contains(r#""advanceOnClick":false"#));
    assert!(json.contains(r#""advanceAfterMs":3000"#));
    let a = serde_json::to_string(&anim_of(AnimPreset::SlideOutLeft, AnimTrigger::OnClick, 2)).unwrap();
    assert!(a.contains(r#""preset":"slide-out-left""#) && a.contains(r#""order":2"#));
    assert!(AnimPreset::ZoomOut.is_exit() && AnimPreset::Spin.is_emphasis() && !AnimPreset::FadeIn.is_exit());
    let cmd: Command = serde_json::from_str(r#"{"type":"setSlideSize","size":{"width":1440,"height":1080},"resize":"scale"}"#).unwrap();
    assert!(matches!(cmd, Command::SetSlideSize { .. }));
}

#[test]
fn new_commands_have_inverses() {
    let base = sample::demo();
    let s1 = base.slides[0].id.clone();
    let theme = Theme {
        name: "새벽".into(),
        colors: vec!["#000000".into()],
        ..Default::default()
    };
    let cmds = vec![
        Command::SetTheme { theme },
        Command::SetSlideHidden {
            slide_id: s1.clone(),
            hidden: true,
        },
        Command::SetShowSettings {
            show: ShowSettings {
                loop_until_esc: true,
                ..Default::default()
            },
        },
        Command::SetSlideSize {
            size: Size { width: 1440, height: 1080 },
            resize: ResizeMode::Scale,
        },
        Command::SetSlideSize {
            size: Size { width: 1440, height: 1080 },
            resize: ResizeMode::Clamp,
        },
        Command::SetSlideSize {
            size: Size { width: 1440, height: 1080 },
            resize: ResizeMode::Keep,
        },
    ];
    for cmd in cmds {
        let mut doc = base.clone();
        let label = format!("{cmd:?}");
        let inv = cmd.apply(&mut doc).unwrap_or_else(|e| panic!("{label}: {e}"));
        assert_ne!(doc, base, "{label}: 변경 없음");
        inv.apply(&mut doc).unwrap();
        assert_eq!(doc, base, "{label}: 역 커맨드가 복원하지 못함");
    }
}

#[test]
fn slide_size_scale_and_clamp() {
    let mut doc = Presentation::new("t");
    let sid = doc.slides[0].id.clone();
    let mut el = text_el("가");
    el.frame = Frame {
        x: 1720.0,
        y: 0.0,
        w: 200.0,
        h: 100.0,
        rotation: 0.0,
    };
    if let Content::Text(t) = &mut el.content {
        t.paragraphs[0].runs[0].size = Some(40.0);
    }
    Command::InsertElement {
        slide_id: sid,
        index: None,
        element: el,
    }
    .apply(&mut doc)
    .unwrap();
    let id = doc.slides[0].elements[0].id.clone();

    // 맞춤 확인: 0.75 배 + 세로 가운데 (1080 - 810) / 2 = 135
    let mut scaled = doc.clone();
    let mut ed = Editor::new(scaled.clone());
    ed.apply(Command::SetSlideSize {
        size: Size { width: 1440, height: 1080 },
        resize: ResizeMode::Scale,
    })
    .unwrap();
    scaled = ed.doc().clone();
    let f = scaled.element(&id).unwrap().frame;
    assert_eq!((f.x, f.y, f.w, f.h), (1290.0, 135.0, 150.0, 75.0));
    let Content::Text(t) = &scaled.element(&id).unwrap().content else {
        panic!()
    };
    assert_eq!(t.paragraphs[0].runs[0].size, Some(30.0));
    assert_eq!(scaled.meta.size, Size { width: 1440, height: 1080 });
    // Undo/Redo
    assert!(ed.undo());
    assert_eq!(ed.doc(), &doc);
    assert!(ed.redo());
    assert_eq!(ed.doc(), &scaled);

    // 최대화: 가로 가운데 이동(-240) 후 안쪽으로 당김 → x = 1440 - 200
    let mut clamped = doc.clone();
    Command::SetSlideSize {
        size: Size { width: 1440, height: 1080 },
        resize: ResizeMode::Clamp,
    }
    .apply(&mut clamped)
    .unwrap();
    let f = clamped.element(&id).unwrap().frame;
    assert_eq!((f.x, f.y, f.w), (1240.0, 0.0, 200.0));

    assert!(
        Command::SetSlideSize {
            size: Size { width: 0, height: 1080 },
            resize: ResizeMode::Keep,
        }
        .apply(&mut doc)
        .is_err()
    );
}

#[test]
fn anim_sequence_orders_across_elements() {
    let mut slide = Slide::new("s".into());
    let mut a = text_el("a");
    a.animations = vec![
        anim_of(AnimPreset::FadeIn, AnimTrigger::OnClick, 0),
        anim_of(AnimPreset::Pulse, AnimTrigger::OnClick, 2),
    ];
    let mut b = text_el("b");
    b.animations = vec![anim_of(AnimPreset::ZoomIn, AnimTrigger::WithPrevious, 1)];
    let mut c = text_el("c");
    c.animations = vec![anim_of(AnimPreset::FadeIn, AnimTrigger::OnClick, 0)];
    slide.elements = vec![a, b, c];
    // (order, 요소, 인덱스): a0(0) c0(0) b0(1) a1(2)
    assert_eq!(html::anim_sequence(&slide), vec![vec![0, 3], vec![2], vec![1]]);
}

#[test]
fn move_to_animation_exports_target_and_roundtrips() {
    let mut doc = sample::demo();
    let mut a = anim_of(AnimPreset::MoveTo, AnimTrigger::OnClick, 0);
    a.to = Some(MoveTarget {
        x: 120.0,
        y: -40.0,
        scale_x: 1.5,
        scale_y: 1.5,
        rotate: 30.0,
        opacity: 0.5,
    });
    let el = &mut doc.slides[0].elements[0];
    el.animations = vec![a.clone()];
    let json = serde_json::to_string(&a).unwrap();
    assert!(json.contains("\"preset\":\"move-to\"") && json.contains("\"scaleX\":1.5"));
    assert_eq!(serde_json::from_str::<Animation>(&json).unwrap(), a);
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    // 하나뿐이어도 도착 상태는 data-anims 로 간다
    assert!(out.contains("data-anim=\"move-to\""));
    assert!(out.contains(
        "&quot;to&quot;:{&quot;x&quot;:120,&quot;y&quot;:-40,&quot;sx&quot;:1.5,&quot;sy&quot;:1.5,&quot;r&quot;:30,&quot;o&quot;:0.5}"
    ));
}

#[test]
fn advanced_animation_options_export_and_validate() {
    let mut ed = Editor::new(sample::demo());
    let slide = ed.doc().slides[0].clone();
    let (el, btn) = (slide.elements[0].id.clone(), slide.elements[1].id.clone());
    let mut pulse = anim_of(AnimPreset::Pulse, AnimTrigger::OnClick, 0);
    pulse.more.repeat_until = Some(RepeatUntil::NextClick);
    pulse.more.trigger_el = Some(btn.clone());
    let mut word = anim_of(AnimPreset::WipeInLeft, AnimTrigger::WithPrevious, 1);
    word.sequence = AnimSequence::ByWord;
    word.more.after = Some(AfterAnim::Dim);
    word.more.rewind = true;
    word.more.repeat = Some(3);
    ed.apply(Command::SetAnimations {
        element_id: el.clone(),
        animations: vec![pulse.clone(), word.clone()],
    })
    .unwrap();
    // 새 필드는 문서 JSON 에 camelCase 로 남고 되읽힌다
    let json = serde_json::to_string(&pulse).unwrap();
    assert!(json.contains("\"repeatUntil\":\"next-click\"") && json.contains(&format!("\"triggerEl\":\"{btn}\"")));
    assert_eq!(serde_json::from_str::<Animation>(&json).unwrap(), pulse);
    let out = html::render_slide_fragment(ed.doc(), &slide.id, &NoAssets).unwrap();
    for want in [
        "&quot;preset&quot;:&quot;pulse&quot;",
        "&quot;until&quot;:&quot;click&quot;",
        &format!("&quot;trig&quot;:&quot;{btn}&quot;"),
        "&quot;preset&quot;:&quot;wipe-in-left&quot;",
        "&quot;seq&quot;:&quot;word&quot;",
        "&quot;repeat&quot;:3",
        "&quot;rewind&quot;:true",
        "&quot;after&quot;:&quot;dim&quot;",
    ] {
        assert!(out.contains(want), "{want} 없음");
    }
    // 잘못된 값은 거부 (Undo 기록 없이)
    let mut bad = anim_of(AnimPreset::Pulse, AnimTrigger::OnClick, 0);
    bad.more.repeat = Some(1);
    assert!(
        ed.apply(Command::SetAnimations {
            element_id: el.clone(),
            animations: vec![bad],
        })
        .is_err()
    );
    let mut bad_stagger = anim_of(AnimPreset::WipeInLeft, AnimTrigger::OnClick, 0);
    bad_stagger.more.stagger = Some(f32::NAN);
    assert!(
        ed.apply(Command::SetAnimations {
            element_id: el,
            animations: vec![bad_stagger],
        })
        .is_err()
    );
    assert!(AnimPreset::SinkDown.is_exit() && AnimPreset::Teeter.is_emphasis() && !AnimPreset::BounceIn.is_exit());
}

#[test]
fn interactions_export_keyboard_attrs_and_reject_script_links() {
    let mut ed = Editor::new(sample::demo());
    let slide = ed.doc().slides[0].clone();
    let (button, target) = (slide.elements[0].id.clone(), slide.elements[1].id.clone());
    ed.apply(Command::SetInteractions {
        element_id: button.clone(),
        interactions: vec![Interaction {
            trigger: InteractionTrigger::Click,
            action: InteractionAction::Show {
                targets: vec![target.clone()],
            },
        }],
        start_hidden: false,
    })
    .unwrap();
    ed.apply(Command::SetInteractions {
        element_id: target.clone(),
        interactions: vec![],
        start_hidden: true,
    })
    .unwrap();
    // 스크립트 링크는 거절
    assert!(
        ed.apply(Command::SetInteractions {
            element_id: button.clone(),
            interactions: vec![Interaction {
                trigger: InteractionTrigger::Hover,
                action: InteractionAction::OpenLink {
                    url: "javascript:alert(1)".into()
                },
            }],
            start_hidden: false,
        })
        .is_err()
    );
    let out = html::render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(out.contains(
        "data-int=\"[{&quot;trigger&quot;:&quot;click&quot;,&quot;action&quot;:{&quot;type&quot;:&quot;show&quot;,&quot;targets&quot;:"
    ));
    assert!(out.contains("data-noadvance tabindex=\"0\" role=\"button\""));
    assert!(out.contains("sf-int-hidden") && out.contains(" data-int-hidden"));
    assert!(out.contains("SlideFlow effects — interact"));
    // 편집 화면 조각에는 런타임 모듈이 없고, 숨김은 .sf-deck 안에서만 (CSS)
    let json = serde_json::to_string(ed.doc()).unwrap();
    assert!(json.contains("\"startHidden\":true"));
    assert!(ed.undo() && ed.undo());
    assert!(
        ed.doc().slides[0]
            .elements
            .iter()
            .all(|e| e.interactions.is_empty() && !e.start_hidden)
    );
}

#[test]
fn export_transition_hidden_multi_anim_and_theme() {
    let mut doc = sample::demo();
    doc.show.loop_until_esc = true;
    doc.theme.colors = vec!["#123456".into()];
    let s1 = &mut doc.slides[0];
    s1.hidden = true;
    s1.transition = Transition {
        kind: TransitionKind::Cover,
        duration_ms: 700,
        direction: TransitionDirection::FromBottom,
        sound: TransitionSound::Pop,
        advance_on_click: false,
        advance_after_ms: Some(2500),
        ..Default::default()
    };
    // 요소 1(글래스 카드)에 두 번째 애니메이션: 강조 펄스를 맨 뒤에
    s1.elements[1].animations.push(anim_of(AnimPreset::Pulse, AnimTrigger::OnClick, 9));
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(out.contains(r#"<div class="sf-deck" data-width="1920" data-height="1080" data-loop="true""#));
    assert!(out.contains(r#"role="region" aria-roledescription="slide""#));
    assert!(out.contains(r#"data-transition="cover" data-transition-duration="700""#));
    assert!(out.contains(
        r#"data-transition-direction="from-bottom" data-transition-sound="pop" data-advance-click="false" data-advance-after="2500" data-hidden="true""#
    ));
    assert!(out.contains("color:#123456;"));
    assert!(out.contains("--sf-font-body:"));
    // 두 번째 슬라이드는 기본값이라 추가 속성 없음
    // 런타임 주석에도 속성 이름이 있으므로 덱 마크업에서만 센다
    assert_eq!(html::render_deck_markup(&doc, &NoAssets).matches("data-hidden=").count(), 1);
    assert!(out.contains(r#"data-anim="zoom-in""#));
    assert!(out.contains(
        r#"data-anims="[{&quot;preset&quot;:&quot;zoom-in&quot;,&quot;trigger&quot;:&quot;after-previous&quot;,&quot;delay&quot;:0,&quot;duration&quot;:700,&quot;easing&quot;:&quot;ease-out&quot;,&quot;order&quot;:0},{&quot;preset&quot;:&quot;pulse&quot;"#
    ));
    // 펄스는 슬라이드의 마지막(3번째 애니메이션 다음) 순번
    assert!(out.contains(r#"&quot;preset&quot;:&quot;pulse&quot;,&quot;trigger&quot;:&quot;on-click&quot;,&quot;delay&quot;:0,&quot;duration&quot;:500,&quot;easing&quot;:&quot;ease-out&quot;,&quot;order&quot;:3}]""#));
    // 숨긴 슬라이드도 소스 JSON 에 남아 왕복된다
    let back = import::html::import(&out).unwrap();
    assert!(back.0.slides[0].hidden);
}

#[test]
fn deck_markup_is_shared_with_export() {
    let doc = sample::demo();
    let deck = html::render_deck_markup(&doc, &NoAssets);
    assert!(deck.starts_with(r#"<div class="sf-deck""#));
    assert!(!deck.contains("<script"));
    assert!(html::render_deck(&doc, &NoAssets, &ExportOptions::default()).contains(&deck));
    assert_eq!(html::theme_font_urls(&doc).len(), 1);
}

#[test]
fn slide_groups_undo_and_validation() {
    let mut ed = Editor::new(sample::demo());
    let s = ed.doc().slides[0].clone();
    assert!(s.elements.len() >= 2, "데모 첫 슬라이드에 요소 2개 이상");
    let ids: Vec<Id> = s.elements.iter().take(2).map(|e| e.id.clone()).collect();
    ed.apply(Command::SetSlideGroups {
        slide_id: s.id.clone(),
        groups: vec![ids.clone()],
    })
    .unwrap();
    assert_eq!(ed.doc().slides[0].groups, vec![ids.clone()]);
    // 저장 형식 왕복
    let json = serde_json::to_string(ed.doc()).unwrap();
    assert!(json.contains("\"groups\""));
    assert!(ed.undo());
    assert!(ed.doc().slides[0].groups.is_empty());
    // 1개짜리, 없는 요소, 중복은 거부
    for bad in [
        vec![vec![ids[0].clone()]],
        vec![vec![ids[0].clone(), "nope".into()]],
        vec![ids.clone(), ids.clone()],
    ] {
        assert!(
            ed.apply(Command::SetSlideGroups {
                slide_id: s.id.clone(),
                groups: bad
            })
            .is_err()
        );
    }
}

#[test]
fn set_content_replaces_table_and_rejects_kind_change() {
    let mut ed = Editor::new(sample::demo());
    let slide_id = ed.doc().slides[0].id.clone();
    let el = Element {
        lock_aspect: false,
        locked: false,
        web: Default::default(),
        id: String::new(),
        frame: Frame {
            x: 0.0,
            y: 0.0,
            w: 600.0,
            h: 300.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content: Content::Table(TableContent::new(2, 2)),
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        name: None,
        hidden: false,
    };
    ed.apply(Command::InsertElement {
        slide_id,
        index: None,
        element: el,
    })
    .unwrap();
    let id = ed.doc().slides[0].elements.last().unwrap().id.clone();
    let mut t = TableContent::new(3, 2);
    t.rows[2].cells[1].text = "셀".into();
    ed.apply(Command::SetContent {
        element_id: id.clone(),
        content: Content::Table(t.clone()),
    })
    .unwrap();
    assert_eq!(ed.doc().element(&id).unwrap().content, Content::Table(t));
    // 칸 수가 안 맞는 표, 다른 종류로 바꾸기는 거부
    let mut bad = TableContent::new(2, 2);
    bad.rows[1].cells.pop();
    assert!(
        ed.apply(Command::SetContent {
            element_id: id.clone(),
            content: Content::Table(bad)
        })
        .is_err()
    );
    assert!(
        ed.apply(Command::SetContent {
            element_id: id.clone(),
            content: Content::Shape {
                shape: ShapeKind::Rect,
                adjust: vec![],
                flip_h: false,
                flip_v: false,
            }
        })
        .is_err()
    );
    assert!(ed.undo());
    assert_eq!(ed.doc().element(&id).unwrap().content, Content::Table(TableContent::new(2, 2)));
}

#[test]
fn model3d_export_carries_model_once_and_roundtrips() {
    let mut doc = sample::demo();
    let mut store = MemoryAssets::default();
    let model =
        slideflow_core::assets::register_asset(&mut doc, &mut store, AssetKind::Model, "model/gltf-binary", vec![7, 8, 9, 10], None);
    let poster = slideflow_core::assets::register_asset(&mut doc, &mut store, AssetKind::Image, "image/png", vec![1, 2, 3], Some((4, 3)));
    let content = Content::Model3d(Model3dContent {
        asset_id: model.id.clone(),
        poster_asset_id: Some(poster.id.clone()),
        yaw: 30.0,
        pitch: 15.0,
        zoom: 1.0,
        auto_rotate: true,
        rotate_speed: 20.0,
        interactive: true,
        color: None,
    });
    for (slide, s) in doc.slides.iter_mut().enumerate().take(2) {
        s.elements.push(Element {
            lock_aspect: false,
            locked: false,
            web: Default::default(),
            id: format!("m{slide}"),
            frame: Frame {
                x: 0.0,
                y: 0.0,
                w: 400.0,
                h: 300.0,
                rotation: 0.0,
            },
            style: Style::default(),
            effects: vec![],
            animations: vec![],
            content: content.clone(),
            interactions: vec![],
            start_hidden: false,
            anchor: None,
            placeholder: None,
            name: None,
            hidden: false,
        });
    }
    let out = html::render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    // 모델 바이트는 덱 끝에 한 번, 정지 그림은 요소마다, 런타임 모듈은 모델이 있을 때만
    let src_tag = format!("class=\"sf-model-src\" data-asset-id=\"{}\"", model.id);
    assert_eq!(out.matches(&src_tag).count(), 1);
    assert_eq!(out.matches("class=\"sf-model-poster\"").count(), 2);
    assert!(out.contains("SlideFlowModel3D"));
    // 캔버스 조각에는 모델 바이트를 넣지 않는다
    let frag = html::render_slide_fragment(&doc, &doc.slides[0].id, &DataUriResolver(&store)).unwrap();
    assert!(!frag.contains("sf-model-src"));
    // HTML 을 다시 열면 모델·정지 그림 바이트가 돌아온다
    let (back, assets) = import::html::import(&out).unwrap();
    let back_model = back.asset(&model.id).unwrap();
    use slideflow_core::assets::AssetStore;
    assert_eq!(assets.get(&back_model.path), Some(&[7u8, 8, 9, 10][..]));
    // 모델이 없는 덱에는 모듈이 들어가지 않는다
    let plain = html::render_deck(&sample::demo(), &NoAssets, &ExportOptions::default());
    assert!(!plain.contains("SlideFlowModel3D"));
}

#[test]
fn imported_font_is_embedded_as_subset_only_when_used() {
    let Ok(bytes) = std::fs::read("C:/Windows/Fonts/arial.ttf") else {
        return;
    };
    let mut doc = sample::demo();
    let mut store = MemoryAssets::default();
    let a = slideflow_core::assets::register_asset(&mut doc, &mut store, AssetKind::Font, "font/ttf", bytes.clone(), None);
    doc.fonts = vec![DocFont {
        family: "My Font".into(),
        source: FontSource::File,
        css_url: None,
        files: vec![FontFile {
            asset_id: a.id.clone(),
            weight: 400,
            italic: false,
        }],
        fallback: vec![],
    }];
    let unused = html::render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    assert!(!unused.contains("@font-face"));
    let mut el = text_el("Hello");
    if let Content::Text(t) = &mut el.content {
        t.paragraphs[0].runs[0].font = Some("My Font".into());
    }
    doc.slides[0].elements.push(el);
    let out = html::render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    let face = out
        .find("@font-face{font-family:'My Font';src:url(data:font/woff2;base64,")
        .expect("font-face");
    let end = out[face..].find(')').unwrap();
    assert!(end < bytes.len() / 2, "서브셋이라 원본보다 훨씬 작아야 함");
    // HTML 을 다시 열면 글꼴 원본은 없으니 PC 글꼴로 바뀌고, 저장도 된다
    let (back, back_assets) = import::html::import(&out).unwrap();
    assert_eq!(back.fonts[0].source, FontSource::System);
    assert!(back.assets.iter().all(|x| x.kind != AssetKind::Font));
    sflow::save(Cursor::new(Vec::new()), &back, &back_assets).unwrap();
    // 글꼴 목록 교체는 Undo 된다
    let mut ed = Editor::new(doc);
    ed.apply(Command::SetFonts { fonts: vec![] }).unwrap();
    assert!(ed.doc().fonts.is_empty());
    assert!(ed.undo());
    assert_eq!(ed.doc().fonts.len(), 1);
}

#[test]
fn typography_exports_weight_spacing_and_line_height() {
    let mut doc = Presentation::new("t");
    let mut el = text_el("가나다");
    if let Content::Text(t) = &mut el.content {
        let p = &mut t.paragraphs[0];
        p.line_height = Some(1.6);
        p.runs[0].bold = true;
        p.runs[0].weight = Some(300);
        p.runs[0].letter_spacing = Some(-0.02);
    }
    el.id = "e9".into();
    doc.slides[0].elements.push(el);
    let html = html::render_deck_markup(&doc, &NoAssets);
    assert!(html.contains("line-height:1.6"), "{html}");
    assert!(html.contains("font-weight:300;"));
    assert!(!html.contains("font-weight:700"), "굵기가 굵게보다 우선");
    assert!(html.contains("letter-spacing:-0.02em"));

    // 새 필드는 기본값이면 JSON 에 쓰지 않는다 (예전 파일과 같은 모양)
    let plain = Presentation::new("t").to_json().unwrap();
    assert!(!plain.contains("lineHeight") && !plain.contains("letterSpacing"));
    let back = Presentation::from_json(&doc.to_json().unwrap()).unwrap();
    // 손으로 넣은 e9 때문에 불러올 때 id 카운터가 9 로 올라간다.
    doc.repair();
    assert_eq!(back, doc);
}

#[test]
fn anchor_and_fill_export_and_undo() {
    let doc = Presentation::new("t");
    let sid = doc.slides[0].id.clone();
    let mut ed = Editor::new(doc);
    ed.apply(Command::InsertElement {
        slide_id: sid.clone(),
        index: None,
        element: text_el("머리말"),
    })
    .unwrap();
    let id = ed.doc().slides[0].elements[0].id.clone();

    // 기본: 위치 기준 없음, 쇼는 레터박스 → 내보내기에 흔적 없음, JSON 에도 없음
    let html0 = html::render_deck_markup(ed.doc(), &NoAssets);
    assert!(!html0.contains("data-fit") && !html0.contains("data-ax"));
    let json0 = ed.doc().to_json().unwrap();
    assert!(!json0.contains("\"anchor\"") && !json0.contains("\"fit\""));

    let anchor = Anchor {
        x: AnchorX::Stretch,
        y: AnchorY::Top,
    };
    ed.apply(Command::SetAnchor {
        element_id: id.clone(),
        anchor: Some(anchor),
    })
    .unwrap();
    ed.apply(Command::SetShowSettings {
        show: ShowSettings {
            fit: StageFit::Fill,
            ..Default::default()
        },
    })
    .unwrap();
    let html1 = html::render_deck_markup(ed.doc(), &NoAssets);
    assert!(html1.contains("data-fit=\"fill\""));
    assert!(html1.contains("data-ax=\"stretch\" data-ay=\"top\""));
    assert!(html1.contains("--sf-ew:300px"));

    // JSON 왕복
    let back = Presentation::from_json(&ed.doc().to_json().unwrap()).unwrap();
    assert_eq!(back.slides[0].elements[0].anchor, Some(anchor));
    assert_eq!(back.show.fit, StageFit::Fill);

    ed.undo();
    ed.undo();
    assert_eq!(ed.doc().slides[0].elements[0].anchor, None);
    assert_eq!(ed.doc().show.fit, StageFit::Letterbox);
}

#[test]
fn amend_joins_previous_undo_step() {
    let mut doc = Presentation::new("t");
    let sid = doc.slides[0].id.clone();
    let mut el = text_el("x");
    el.id = "a".into();
    doc.slide_mut(&sid).unwrap().elements.push(el);
    let mut ed = Editor::new(doc);
    let frame = |ed: &Editor| ed.doc().slides[0].elements[0].frame;
    let before = frame(&ed);
    let mut moved = before;
    moved.x += 10.0;
    ed.apply(Command::SetFrames {
        frames: vec![("a".into(), moved)],
    })
    .unwrap();
    let mut taller = moved;
    taller.h += 50.0;
    ed.amend(Command::SetFrames {
        frames: vec![("a".into(), taller)],
    })
    .unwrap();
    assert_eq!(frame(&ed), taller);
    assert!(ed.undo());
    assert_eq!(frame(&ed), before);
    assert!(!ed.can_undo());
    assert!(ed.redo());
    assert_eq!(frame(&ed), taller);
}

// ---------- 슬라이드 마스터·레이아웃 ----------

fn master_doc() -> (Editor, Id, Id) {
    let mut doc = Presentation::new("m");
    doc.ensure_master();
    let layout = doc.layouts[2].id.clone(); // 제목 및 내용
    let slide = doc.slide_from_layout(&layout).unwrap();
    let mut ed = Editor::new(doc);
    ed.apply(Command::InsertSlide { index: None, slide }).unwrap();
    let sid = ed.doc().slides[1].id.clone();
    (ed, layout, sid)
}

#[test]
fn layout_placeholder_moves_follow_unless_slide_moved_it() {
    let (mut ed, layout, sid) = master_doc();
    let title_ph = ed.doc().slide(&layout).unwrap().elements[0].clone();
    let slide_title = ed.doc().slide(&sid).unwrap().elements[0].id.clone();
    let mut moved = title_ph.frame;
    moved.y += 40.0;
    ed.apply(Command::SetFrames {
        frames: vec![(title_ph.id.clone(), moved)],
    })
    .unwrap();
    assert_eq!(ed.doc().element(&slide_title).unwrap().frame, moved);
    // 슬라이드에서 직접 옮기면 더는 따라가지 않는다
    let mut own = moved;
    own.x += 5.0;
    ed.apply(Command::SetFrames {
        frames: vec![(slide_title.clone(), own)],
    })
    .unwrap();
    let mut again = moved;
    again.y += 40.0;
    ed.apply(Command::SetFrames {
        frames: vec![(title_ph.id.clone(), again)],
    })
    .unwrap();
    assert_eq!(ed.doc().element(&slide_title).unwrap().frame, own);
    // 되돌리기
    ed.undo();
    ed.undo();
    ed.undo();
    assert_eq!(ed.doc().element(&slide_title).unwrap().frame, title_ph.frame);
}

#[test]
fn master_graphics_render_behind_slides_and_can_be_hidden() {
    let (mut ed, layout, sid) = master_doc();
    let master = ed.doc().layouts[0].id.clone();
    let mut logo = text_el("로고");
    logo.id = "logo".into();
    ed.apply(Command::InsertElement {
        slide_id: master.clone(),
        index: None,
        element: logo,
    })
    .unwrap();
    ed.apply(Command::SetSlideBackground {
        slide_id: layout.clone(),
        background: Some(Background::Solid { color: "#123456".into() }),
    })
    .unwrap();
    let html = html::render_slide_fragment(ed.doc(), &sid, &NoAssets).unwrap();
    assert!(html.contains("data-el-id=\"logo\""));
    assert!(html.contains("#123456"));
    // 레이아웃 개체 틀은 슬라이드에 그리지 않는다 (슬라이드에 복사본이 있다)
    let ph = &ed.doc().slide(&layout).unwrap().elements[0].id;
    assert!(!html.contains(&format!("data-el-id=\"{ph}\"")));
    ed.apply(Command::SetSlideLayout {
        slide_id: sid.clone(),
        layout: Some(layout.clone()),
        hide_master: true,
    })
    .unwrap();
    let html = html::render_slide_fragment(ed.doc(), &sid, &NoAssets).unwrap();
    assert!(!html.contains("data-el-id=\"logo\""));
    // 내보내기 전체 HTML 에는 레이아웃이 슬라이드로 나오지 않는다
    let full = html::render_deck_markup(ed.doc(), &NoAssets);
    assert_eq!(full.matches("class=\"sf-slide\"").count(), ed.doc().slides.len());
}

#[test]
fn apply_layout_maps_placeholders_and_old_text_boxes() {
    let (mut ed, _, sid) = master_doc();
    let two = ed.doc().layouts[4].id.clone(); // 콘텐츠 2개
    let before = ed.doc().slide(&sid).unwrap().clone();
    ed.apply(Command::ApplyLayout {
        slide_id: sid.clone(),
        layout_id: two.clone(),
    })
    .unwrap();
    let s = ed.doc().slide(&sid).unwrap();
    assert_eq!(s.layout.as_deref(), Some(two.as_str()));
    assert_eq!(s.elements.len(), 3);
    assert_eq!(s.elements[0].id, before.elements[0].id);
    assert!(!s.elements[2].id.is_empty());
    ed.undo();
    assert_eq!(ed.doc().slide(&sid).unwrap(), &before);
    // 예전 문서: 표시 없는 텍스트 상자도 개체 틀이 된다
    let mut plain = text_el("옛 제목");
    plain.id = "old".into();
    ed.apply(Command::InsertElement {
        slide_id: ed.doc().slides[0].id.clone(),
        index: None,
        element: plain,
    })
    .unwrap();
    let s0 = ed.doc().slides[0].id.clone();
    ed.apply(Command::ApplyLayout {
        slide_id: s0.clone(),
        layout_id: two,
    })
    .unwrap();
    let old = ed.doc().element("old").unwrap();
    assert!(old.placeholder.is_some());
    assert_eq!(ed.doc().slide(&s0).unwrap().elements.len(), 3);
}

#[test]
fn delete_layout_unlinks_slides_and_undo_restores() {
    let (mut ed, layout, sid) = master_doc();
    let master = ed.doc().layouts[0].id.clone();
    assert!(ed.apply(Command::DeleteLayout { layout_id: master }).is_err());
    ed.apply(Command::DeleteLayout { layout_id: layout.clone() }).unwrap();
    assert_eq!(ed.doc().slide(&sid).unwrap().layout, None);
    assert!(ed.doc().slide(&layout).is_none());
    ed.undo();
    assert_eq!(ed.doc().slide(&sid).unwrap().layout.as_deref(), Some(layout.as_str()));
    assert_eq!(ed.doc().layouts[2].id, layout);
}

#[test]
fn mark_saved_revision_keeps_dirty_when_edited_during_async_save() {
    let mut ed = Editor::new(Presentation::new("t"));
    let sid = ed.doc().slides[0].id.clone();
    ed.apply(Command::InsertElement {
        slide_id: sid.clone(),
        index: None,
        element: text_el("1"),
    })
    .unwrap();
    let snap_rev = ed.revision();
    assert!(ed.is_dirty());

    // 저장하는 동안 사용자가 한 번 더 편집함
    ed.apply(Command::InsertElement {
        slide_id: sid,
        index: None,
        element: text_el("2"),
    })
    .unwrap();
    ed.mark_saved_revision(snap_rev);
    assert!(ed.is_dirty());

    // 최신 리비전을 저장 완료하면 깨끗해짐
    let latest_rev = ed.revision();
    ed.mark_saved_revision(latest_rev);
    assert!(!ed.is_dirty());
}

#[test]
fn element_name_and_hidden_undo_and_export() {
    let mut ed = Editor::new(sample::demo());
    let id = ed.doc().slides[0].elements[0].id.clone();

    // 앞뒤 공백 정리, 빈 문자열이면 None, 120자 초과는 거부
    ed.apply(Command::SetElementName {
        element_id: id.clone(),
        name: Some("  히어로 배너  ".into()),
    })
    .unwrap();
    assert_eq!(ed.doc().element(&id).unwrap().name.as_deref(), Some("히어로 배너"));

    ed.apply(Command::SetElementName {
        element_id: id.clone(),
        name: Some("   ".into()),
    })
    .unwrap();
    assert_eq!(ed.doc().element(&id).unwrap().name, None);

    assert!(
        ed.apply(Command::SetElementName {
            element_id: id.clone(),
            name: Some("가".repeat(121)),
        })
        .is_err()
    );

    assert!(ed.undo());
    assert_eq!(ed.doc().element(&id).unwrap().name.as_deref(), Some("히어로 배너"));
    assert!(ed.undo());
    assert_eq!(ed.doc().element(&id).unwrap().name, None);
    assert!(ed.redo());
    assert_eq!(ed.doc().element(&id).unwrap().name.as_deref(), Some("히어로 배너"));

    // 개체 숨기기: 내보낸 HTML 에 display:none 과 aria-hidden="true" 반영, Undo 로 복원
    ed.apply(Command::SetElementHidden {
        element_id: id.clone(),
        hidden: true,
    })
    .unwrap();
    assert!(ed.doc().element(&id).unwrap().hidden);
    let out = html::render_deck_markup(ed.doc(), &NoAssets);
    assert!(out.contains("display:none;"));
    assert!(out.contains("aria-hidden=\"true\""));

    assert!(ed.undo());
    assert!(!ed.doc().element(&id).unwrap().hidden);
    let restored = html::render_deck_markup(ed.doc(), &NoAssets);
    assert!(!restored.contains("aria-hidden=\"true\""));
}

#[test]
fn text_direction_columns_and_convert_content() {
    let doc = Presentation::new("텍스트");
    let sid = doc.slides[0].id.clone();
    let mut ed = Editor::new(doc);
    let mut el = text_el("첫째 줄");
    if let Content::Text(t) = &mut el.content {
        t.direction = TextDirection::Vertical;
        t.columns = Some(2);
        t.column_gap = Some(32.0);
    }
    ed.apply(Command::InsertElement {
        slide_id: sid.clone(),
        index: None,
        element: el,
    })
    .unwrap();
    let id = ed.doc().slides[0].elements[0].id.clone();

    // JSON 왕복·HTML 렌더링 확인
    let html_vert = html::render_deck_markup(ed.doc(), &NoAssets);
    assert!(html_vert.contains("writing-mode:vertical-rl;text-orientation:upright"));
    assert!(html_vert.contains("<div class=\"sf-text-cols\" style=\"column-count:2;column-gap:32px;width:100%\">"));
    let back = Presentation::from_json(&ed.doc().to_json().unwrap()).unwrap();
    assert_eq!(back, *ed.doc());

    // 90도 / 270도 회전 및 잘못된 단 수·간격 거부
    let Content::Text(mut tc) = ed.doc().element(&id).unwrap().content.clone() else {
        panic!()
    };
    tc.direction = TextDirection::Rotate90;
    ed.apply(Command::SetTextContent {
        element_id: id.clone(),
        content: tc.clone(),
    })
    .unwrap();
    assert!(html::render_deck_markup(ed.doc(), &NoAssets).contains("writing-mode:vertical-rl;text-orientation:mixed"));

    tc.direction = TextDirection::Rotate270;
    ed.apply(Command::SetTextContent {
        element_id: id.clone(),
        content: tc.clone(),
    })
    .unwrap();
    assert!(html::render_deck_markup(ed.doc(), &NoAssets).contains("writing-mode:vertical-lr;transform:rotate(180deg)"));

    let mut bad_cols = tc.clone();
    bad_cols.columns = Some(4);
    assert!(
        ed.apply(Command::SetTextContent {
            element_id: id.clone(),
            content: bad_cols,
        })
        .is_err()
    );
    let mut bad_gap = tc;
    bad_gap.column_gap = Some(-10.0);
    assert!(
        ed.apply(Command::SetTextContent {
            element_id: id.clone(),
            content: bad_gap,
        })
        .is_err()
    );

    // 텍스트 → 다이어그램 변환 및 Undo/Redo, Frame 변환 거부
    ed.apply(Command::ConvertContent {
        element_id: id.clone(),
        content: Content::Diagram(DiagramContent {
            layout: DiagramLayout::Cycle,
            items: vec![DiagramItem {
                text: "첫째 줄".into(),
                level: 0,
            }],
            palette: DiagramPalette::Accent,
            color: None,
            font_size: None,
        }),
    })
    .unwrap();
    assert!(matches!(ed.doc().element(&id).unwrap().content, Content::Diagram(_)));
    assert!(ed.undo());
    assert!(matches!(ed.doc().element(&id).unwrap().content, Content::Text(_)));
    assert!(ed.redo());
    assert!(matches!(ed.doc().element(&id).unwrap().content, Content::Diagram(_)));

    assert!(
        ed.apply(Command::ConvertContent {
            element_id: id.clone(),
            content: Content::Frame(FrameContent::default()),
        })
        .is_err()
    );

    let frame_el = Element {
        content: Content::Frame(FrameContent::default()),
        ..text_el("")
    };
    ed.apply(Command::InsertElement {
        slide_id: sid,
        index: None,
        element: frame_el,
    })
    .unwrap();
    let fid = ed.doc().slides[0].elements.last().unwrap().id.clone();
    assert!(
        ed.apply(Command::ConvertContent {
            element_id: fid,
            content: Content::Text(TextContent::default()),
        })
        .is_err()
    );
}

#[test]
fn media_timeline_options_validate_export_and_clone_remap() {
    let mut doc = Presentation::new("미디어");
    let mut store = MemoryAssets::default();
    let asset = slideflow_core::assets::register_asset(&mut doc, &mut store, AssetKind::Audio, "audio/mpeg", vec![1, 2, 3], None);
    let sid = doc.slides[0].id.clone();

    let media = MediaOptions {
        autoplay: false,
        looping: true,
        start: Some(MediaStart::Auto),
        trim_start_ms: Some(1500),
        trim_end_ms: Some(9000),
        fade_in_ms: Some(800),
        fade_out_ms: Some(1200),
        volume: Some(0.65),
        muted: false,
        play_across_slides: true,
        hide_while_not_playing: true,
        rewind_after_play: true,
        bookmarks: vec![MediaBookmark {
            id: "bm1".into(),
            label: "강조 시점".into(),
            time_ms: 3500,
        }],
    };
    let mut med_el = text_el("");
    med_el.id = "m1".into();
    med_el.content = Content::Audio {
        asset_id: asset.id.clone(),
        media: media.clone(),
    };
    let mut box_el = text_el("등장");
    box_el.id = "b1".into();
    box_el.animations = vec![Animation {
        bookmark_trigger: Some(BookmarkTrigger {
            media_id: "m1".into(),
            bookmark_id: "bm1".into(),
        }),
        ..anim_of(AnimPreset::FadeIn, AnimTrigger::OnClick, 0)
    }];
    Command::InsertElement {
        slide_id: sid.clone(),
        index: None,
        element: med_el,
    }
    .apply(&mut doc)
    .unwrap();
    Command::InsertElement {
        slide_id: sid.clone(),
        index: None,
        element: box_el,
    }
    .apply(&mut doc)
    .unwrap();

    // JSON 왕복 및 HTML data-sf-* / data-anims "bm" 출력 확인
    let back = Presentation::from_json(&doc.to_json().unwrap()).unwrap();
    assert_eq!(back, doc);
    let html = html::render_slide_fragment(&doc, &sid, &DataUriResolver(&store)).unwrap();
    for needle in [
        "data-sf-autoplay",
        "data-sf-trim-start=\"1500\"",
        "data-sf-trim-end=\"9000\"",
        "data-sf-fade-in=\"800\"",
        "data-sf-fade-out=\"1200\"",
        "data-sf-volume=\"0.65\"",
        "data-sf-across=\"true\"",
        "data-sf-hide-idle=\"true\"",
        "data-sf-rewind=\"true\"",
        "data-sf-bookmarks=",
        "&quot;bm&quot;:{&quot;m&quot;:&quot;m1&quot;,&quot;b&quot;:&quot;bm1&quot;}",
    ] {
        assert!(html.contains(needle), "{needle} 없음: {html}");
    }

    // 잘못된 트리밍·볼륨 거부
    let mut bad_trim = media.clone();
    bad_trim.trim_end_ms = Some(1000);
    assert!(bad_trim.validate().is_err());
    let mut bad_vol = media;
    bad_vol.volume = Some(1.5);
    assert!(bad_vol.validate().is_err());

    // 슬라이드 복제 시 책갈피 트리거의 mediaId 도 새 요소 id 로 함께 변경됨
    let mut dup = doc.slides[0].clone();
    dup.id = String::new();
    Command::InsertSlide { index: None, slide: dup }.apply(&mut doc).unwrap();
    let copied_m = &doc.slides[1].elements[0].id;
    let copied_bt = doc.slides[1].elements[1].animations[0].bookmark_trigger.as_ref().unwrap();
    assert_ne!(copied_m, "m1");
    assert_eq!(copied_bt.media_id, *copied_m);
}

#[test]
fn animation_emphasis_sound_and_reverse_order_roundtrip() {
    let presets = [
        AnimPreset::LineColor,
        AnimPreset::ObjectColor,
        AnimPreset::ComplementaryColor,
        AnimPreset::BrushColor,
        AnimPreset::BoldReveal,
    ];
    for p in presets {
        assert!(p.is_emphasis());
    }

    let mut doc = sample::demo();
    let sid = doc.slides[0].id.clone();
    let mut el = text_el("첫 줄\n둘째 줄");
    el.id = "rev1".into();
    el.animations = vec![
        Animation {
            color: Some("#2563eb".into()),
            sound: TransitionSound::Chime,
            reverse_order: true,
            sequence: AnimSequence::ByParagraph,
            ..anim_of(AnimPreset::LineColor, AnimTrigger::OnClick, 0)
        },
        anim_of(AnimPreset::ObjectColor, AnimTrigger::AfterPrevious, 1),
        anim_of(AnimPreset::ComplementaryColor, AnimTrigger::AfterPrevious, 2),
        anim_of(AnimPreset::BrushColor, AnimTrigger::AfterPrevious, 3),
        anim_of(AnimPreset::BoldReveal, AnimTrigger::AfterPrevious, 4),
    ];
    Command::InsertElement {
        slide_id: sid.clone(),
        index: None,
        element: el,
    }
    .apply(&mut doc)
    .unwrap();

    let json = serde_json::to_string(&doc).unwrap();
    let back: Presentation = serde_json::from_str(&json).unwrap();
    let inserted = back.slides[0].elements.last().unwrap();
    assert_eq!(inserted.animations[0].sound, TransitionSound::Chime);
    assert!(inserted.animations[0].reverse_order);

    let html = html::render_slide_fragment(&back, &sid, &NoAssets).unwrap();
    for needle in [
        "line-color",
        "object-color",
        "complementary-color",
        "brush-color",
        "bold-reveal",
        "&quot;sound&quot;:&quot;chime&quot;",
        "&quot;rev&quot;:true",
    ] {
        assert!(html.contains(needle), "{needle} 없음: {html}");
    }
}

#[test]
fn show_settings_custom_shows_kiosk_range_and_export() {
    let mut doc = sample::demo();
    let s1 = doc.slides[0].id.clone();
    let s2 = doc.slides[1].id.clone();
    let mut store = MemoryAssets::default();
    let asset = slideflow_core::assets::register_asset(&mut doc, &mut store, AssetKind::Audio, "audio/mpeg", vec![1, 2, 3], None);
    let mut aud = text_el("");
    aud.id = "aud1".into();
    aud.content = Content::Audio {
        asset_id: asset.id.clone(),
        media: MediaOptions::default(),
    };
    Command::InsertElement {
        slide_id: s1.clone(),
        index: None,
        element: aud,
    }
    .apply(&mut doc)
    .unwrap();

    // 잘못된 범위와 중복 쇼 id 거부
    let bad_range = ShowSettings {
        slide_from: Some(3),
        slide_to: Some(1),
        ..Default::default()
    };
    assert!(bad_range.validate().is_err());
    let dup_show = ShowSettings {
        custom_shows: vec![
            CustomShow {
                id: "cs1".into(),
                name: "요약".into(),
                slide_ids: vec![s1.clone()],
            },
            CustomShow {
                id: "cs1".into(),
                name: "중복".into(),
                slide_ids: vec![s2.clone()],
            },
        ],
        ..Default::default()
    };
    assert!(dup_show.validate().is_err());

    let mut ed = Editor::new(doc);
    let show = ShowSettings {
        kind: ShowKind::Kiosk,
        loop_until_esc: true,
        without_animation: true,
        without_narration: true,
        use_timings: false,
        show_media_controls: false,
        active_custom_show: Some("cs1".into()),
        custom_shows: vec![CustomShow {
            id: "cs1".into(),
            name: "발췌".into(),
            slide_ids: vec![s2.clone(), s1.clone()],
        }],
        ..Default::default()
    };
    ed.apply(Command::SetShowSettings { show: show.clone() }).unwrap();
    let html_out = html::render_deck_markup(ed.doc(), &DataUriResolver(&store));
    for needle in [
        "data-show-kind=\"kiosk\"",
        "data-no-anim=\"true\"",
        "data-no-narration=\"true\"",
        "data-auto-advance=\"false\"",
        "data-media-controls=\"false\"",
        &format!("data-slide-order=\"{s2},{s1}\""),
    ] {
        assert!(html_out.contains(needle), "{needle} 없음: {html_out}");
    }
    assert!(!html_out.contains(&format!("<audio data-asset-id=\"{}\" controls", asset.id)));

    ed.undo();
    assert_eq!(ed.doc().show, ShowSettings::default());
    ed.redo();
    assert_eq!(ed.doc().show, show);
}

#[test]
fn meta_properties_protection_and_html_head_export() {
    let mut ed = Editor::new(Presentation::new("초안"));
    let props = MetaProperties {
        title: "분기 보고서".into(),
        author: Some("홍길동".into()),
        subject: Some("매출 분석 <요약>".into()),
        keywords: vec!["실적".into(), "전략".into()],
        category: Some("경영".into()),
        finalized: true,
        read_only: true,
        password_hash: Some("a".repeat(64)),
    };
    ed.apply(Command::SetMetaProperties { props: props.clone() }).unwrap();
    assert_eq!(ed.doc().meta.title, "분기 보고서");
    assert_eq!(ed.doc().meta.author.as_deref(), Some("홍길동"));
    assert!(ed.doc().meta.finalized);
    assert!(ed.doc().meta.read_only);

    let out = html::render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(out.contains("<meta name=\"author\" content=\"홍길동\">"));
    assert!(out.contains("<meta name=\"description\" content=\"매출 분석 &lt;요약&gt;\">"));
    assert!(out.contains("<meta name=\"keywords\" content=\"실적, 전략\">"));

    let (back, _) = slideflow_core::import::html::import(&out).unwrap();
    assert_eq!(back.meta.author, props.author);
    assert_eq!(back.meta.subject, props.subject);
    assert_eq!(back.meta.keywords, props.keywords);
    assert_eq!(back.meta.finalized, true);
    assert_eq!(back.meta.read_only, true);

    assert!(ed.undo());
    assert_eq!(ed.doc().meta.title, "초안");
    assert!(!ed.doc().meta.finalized);
    assert!(ed.doc().meta.author.is_none());
}

#[test]
fn cameo_element_roundtrip_and_html_export() {
    let mut ed = Editor::new(Presentation::new("카메오"));
    let sid = ed.doc().slides[0].id.clone();
    let el = Element {
        id: String::new(),
        frame: Frame {
            x: 1400.0,
            y: 680.0,
            w: 360.0,
            h: 360.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content: Content::Cameo(CameoContent::default()),
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        lock_aspect: true,
        locked: false,
        web: WebProps::default(),
        name: Some("발표자 카메라".into()),
        hidden: false,
    };
    ed.apply(Command::InsertElement {
        slide_id: sid,
        index: None,
        element: el,
    })
    .unwrap();
    let out = html::render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(out.contains("sf-cameo"));
    assert!(out.contains("data-sf-cameo=\"true\""));
    assert!(out.contains("data-sf-mirror=\"true\""));
    assert!(out.contains("clip-path:path("));
    let (back, _) = slideflow_core::import::html::import(&out).unwrap();
    assert_eq!(back, *ed.doc());
}

#[test]
fn semantic_html_and_aria_export() {
    let mut ed = Editor::new(Presentation::new("접근성 덱"));
    ed.apply(Command::SetDocMeta {
        title: None,
        lang: Some("en-US".into()),
    })
    .unwrap();
    let sid = ed.doc().slides[0].id.clone();

    let mut title = text_el("제목 텍스트");
    title.id = "t1".into();
    title.placeholder = Some(Placeholder {
        kind: PlaceholderKind::Title,
        index: 0,
    });
    let mut sub = text_el("부제목 텍스트");
    sub.id = "t2".into();
    sub.placeholder = Some(Placeholder {
        kind: PlaceholderKind::Subtitle,
        index: 0,
    });
    let mut deco = Element {
        id: "img1".into(),
        frame: Frame {
            x: 0.0,
            y: 0.0,
            w: 100.0,
            h: 100.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content: Content::Image {
            asset_id: "a1".into(),
            alt: "무시됨".into(),
            crop: Default::default(),
            mask: None,
            decorative: true,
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
    };
    let mut btn = text_el("");
    btn.id = "btn1".into();
    btn.content = Content::Shape {
        shape: ShapeKind::RoundRect,
        adjust: vec![],
        flip_h: false,
        flip_v: false,
    };
    btn.interactions = vec![Interaction {
        trigger: InteractionTrigger::Click,
        action: InteractionAction::NextSlide,
    }];
    let mut table = TableContent::new(2, 2);
    table.first_column = true;
    let tbl_el = Element {
        id: "tbl1".into(),
        content: Content::Table(table),
        ..deco.clone()
    };
    deco.id = "img1".into();

    let mut store = MemoryAssets::default();
    let a = slideflow_core::assets::register_asset(
        &mut Presentation::new("tmp"),
        &mut store,
        AssetKind::Image,
        "image/png",
        vec![1, 2],
        None,
    );
    let mut doc = ed.doc().clone();
    doc.assets.push(Asset { id: "a1".into(), ..a });
    doc.footer = Some(Footer {
        show_slide_number: true,
        ..Footer::default()
    });
    let s = doc.slide_mut(&sid).unwrap();
    s.elements = vec![title, sub, deco, btn, tbl_el];

    let out = html::render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    assert!(out.contains("<html lang=\"en-US\">"));
    assert!(out.contains(r#"role="region" aria-roledescription="presentation" aria-label="접근성 덱""#));
    assert!(out.contains(r#"role="region" aria-roledescription="slide" aria-label="슬라이드 1: 제목 텍스트""#));
    assert!(out.contains("<h1 style=\"text-align:left\">제목 텍스트</h1>"));
    assert!(out.contains("<h2 style=\"text-align:left\">부제목 텍스트</h2>"));
    assert!(out.contains(r#"<img alt="" aria-hidden="true""#));
    assert!(out.contains(r#"role="button" aria-label="다음 슬라이드""#));
    assert!(out.contains("<thead>") && out.contains(r#"scope="col""#) && out.contains(r#"scope="row""#));
    assert!(out.contains("<footer class=\"sf-footer\">"));

    // 빈 언어 코드는 lang 제거로 복원 가능
    ed.apply(Command::SetDocMeta {
        title: None,
        lang: Some(String::new()),
    })
    .unwrap();
    assert_eq!(ed.doc().meta.lang, None);
    ed.undo();
    assert_eq!(ed.doc().meta.lang.as_deref(), Some("en-US"));
}
