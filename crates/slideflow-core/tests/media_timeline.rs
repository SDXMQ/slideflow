//! 미디어 타임라인: 트리밍·페이드·볼륨·책갈피 저장/검사/내보내기, 책갈피 트리거.

use slideflow_core::assets::register_asset;
use slideflow_core::export::html::{self, DataUriResolver};
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, MemoryAssets, Presentation};

fn el(id: &str, content: Content) -> Element {
    Element {
        lock_aspect: false,
        locked: false,
        web: Default::default(),
        id: id.into(),
        frame: Frame {
            x: 100.0,
            y: 100.0,
            w: 640.0,
            h: 360.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content,
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
    }
}

fn media() -> MediaOptions {
    MediaOptions {
        trim_start_ms: 1500,
        trim_end_ms: Some(9000),
        fade_in_ms: 500,
        fade_out_ms: 1000,
        volume: Some(40),
        bookmarks: vec![MediaBookmark {
            id: "b1".into(),
            name: "후렴".into(),
            time_ms: 4250,
        }],
        ..Default::default()
    }
}

fn deck() -> (Presentation, MemoryAssets) {
    let mut doc = Presentation::new("미디어");
    let mut store = MemoryAssets::default();
    let a = register_asset(&mut doc, &mut store, AssetKind::Video, "video/mp4", vec![0, 1, 2], None);
    doc.slides[0].elements = vec![
        el(
            "v1",
            Content::Video {
                asset_id: a.id.clone(),
                media: media(),
            },
        ),
        el("t1", Content::Text(TextContent::default())),
    ];
    (doc, store)
}

#[test]
fn media_options_round_trip_and_stay_compact() {
    let (doc, _) = deck();
    let json = doc.to_json().unwrap();
    assert!(json.contains("\"trimStartMs\": 1500") && json.contains("\"timeMs\": 4250"));
    let back = Presentation::from_json(&json).unwrap();
    assert_eq!(back.slides[0].elements[0].content, doc.slides[0].elements[0].content);
    // 기본값은 쓰지 않는다 (예전 문서와 같은 모양)
    let plain = serde_json::to_string(&MediaOptions::default()).unwrap();
    assert_eq!(plain, r#"{"autoplay":false,"loop":false}"#);
}

#[test]
fn invalid_media_options_are_rejected() {
    let (doc, _) = deck();
    let mut ed = Editor::new(doc);
    let set = |ed: &mut Editor, m: MediaOptions| {
        ed.apply(Command::SetContent {
            element_id: "v1".into(),
            content: Content::Video {
                asset_id: "x".into(),
                media: m,
            },
        })
    };
    let bad = [
        MediaOptions {
            trim_start_ms: 5000,
            trim_end_ms: Some(4000),
            ..media()
        },
        MediaOptions {
            volume: Some(101),
            ..media()
        },
        MediaOptions {
            bookmarks: vec![
                MediaBookmark {
                    id: "a".into(),
                    name: String::new(),
                    time_ms: 1,
                },
                MediaBookmark {
                    id: "a".into(),
                    name: String::new(),
                    time_ms: 2,
                },
            ],
            ..media()
        },
        MediaOptions {
            bookmarks: vec![MediaBookmark {
                id: "a\"><script>".into(),
                name: String::new(),
                time_ms: 1,
            }],
            ..media()
        },
    ];
    for m in bad {
        assert!(set(&mut ed, m.clone()).is_err(), "{m:?}");
    }
    assert!(set(&mut ed, MediaOptions::default()).is_ok());
}

#[test]
fn export_writes_media_timeline_and_bookmark_trigger() {
    let (mut doc, store) = deck();
    let anim: Animation = serde_json::from_value(serde_json::json!({
        "preset": "fade-in", "trigger": "on-click", "durationMs": 500,
        "triggerEl": "v1", "triggerMark": "b1"
    }))
    .unwrap();
    doc.slides[0].elements[1].animations = vec![anim];
    let html = html::render_slide_fragment(&doc, &doc.slides[0].id.clone(), &DataUriResolver(&store)).unwrap();
    assert!(html.contains("data-sf-trim=\"1.5,9\""), "{html}");
    assert!(html.contains("data-sf-fade=\"0.5,1\""));
    assert!(html.contains("data-sf-volume=\"0.4\""));
    assert!(html.contains("data-sf-marks=\"b1:4.25\""));
    assert!(html.contains("&quot;trig&quot;:&quot;v1&quot;") && html.contains("&quot;mark&quot;:&quot;b1&quot;"), "{html}");

    // 책갈피 없이 표시만 있는 트리거는 검사에서 막는다
    let mut ed = Editor::new(doc);
    let orphan: Animation = serde_json::from_value(serde_json::json!({
        "preset": "fade-in", "trigger": "on-click", "durationMs": 500, "triggerMark": "b1"
    }))
    .unwrap();
    assert!(!orphan.is_valid());
    assert!(ed
        .apply(Command::SetAnimations {
            element_id: "t1".into(),
            animations: vec![orphan],
        })
        .is_err());
}
