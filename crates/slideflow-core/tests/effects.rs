//! JS 효과 (runtime/effects): 모델 직렬화, 커맨드, 내보내기 모듈 포함 여부.

use pretty_assertions::assert_eq;
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Presentation};

fn text_el(text: &str, effects: Vec<Effect>) -> Element {
    Element {
        id: String::new(),
        frame: Frame {
            x: 100.0,
            y: 100.0,
            w: 600.0,
            h: 200.0,
            rotation: 0.0,
        },
        style: Style::default(),
        effects,
        animations: vec![],
        content: Content::Text(TextContent {
            paragraphs: vec![Paragraph {
                runs: vec![Run::plain(text)],
                ..Default::default()
            }],
            ..Default::default()
        }),
    }
}

fn doc_with(effects: Vec<Effect>, ambient: Option<AmbientEffect>) -> Presentation {
    let mut doc = Presentation::new("효과");
    doc.slides[0].ambient = ambient;
    doc.slides[0].elements.push(Element {
        id: "e1".into(),
        ..text_el("1,234", effects)
    });
    doc
}

fn aurora() -> AmbientEffect {
    AmbientEffect {
        kind: AmbientKind::Aurora,
        colors: vec!["#7f5af0".into(), "#2cb67d".into()],
        speed: 1.0,
        density: 0.5,
        grain: true,
        parallax: false,
    }
}

#[test]
fn old_documents_without_effect_fields_still_load() {
    let doc = Presentation::new("이전");
    let mut v: serde_json::Value = serde_json::from_str(&doc.to_json().unwrap()).unwrap();
    v["slides"][0].as_object_mut().unwrap().remove("ambient");
    let back = Presentation::from_json(&v.to_string()).unwrap();
    assert_eq!(back.slides[0].ambient, None);
    // 앰비언트가 없으면 키 자체를 쓰지 않는다 (기존 파일과 바이트 호환)
    assert!(!doc.to_json().unwrap().contains("ambient"));
}

#[test]
fn ambient_and_element_effects_round_trip() {
    let effects = vec![
        Effect::Motion {
            kind: MotionKind::Float,
            speed: 1.5,
            amount: 0.4,
            color: None,
        },
        Effect::TextEffect {
            kind: TextEffectKind::CountUp,
            stagger_ms: 0,
            duration_ms: 1500,
        },
        Effect::DrawOn { duration_ms: 1200 },
        Effect::Keyframes {
            duration_ms: 2000,
            repeat: true,
            easing: Easing::EaseInOut,
            frames: vec![
                MotionKeyframe {
                    offset: 0.0,
                    x: 0.0,
                    y: 0.0,
                    scale: 1.0,
                    rotate: 0.0,
                    opacity: 1.0,
                },
                MotionKeyframe {
                    offset: 1.0,
                    x: 200.0,
                    y: -40.0,
                    scale: 1.2,
                    rotate: 15.0,
                    opacity: 0.5,
                },
            ],
        },
        Effect::MotionPath {
            points: vec![[0.0, 0.0], [300.0, 100.0], [600.0, 0.0]],
            duration_ms: 3000,
            repeat: false,
            auto_rotate: true,
            easing: Easing::Linear,
        },
        Effect::MorphKey { key: "logo".into() },
        Effect::Tilt { max_deg: 12.0 },
        Effect::Extrude {
            depth: 8.0,
            color: "#333333".into(),
            spin: true,
        },
    ];
    let mut doc = doc_with(effects, Some(aurora()));
    doc.slides[0].transition.kind = TransitionKind::Cube;
    let json = doc.to_json().unwrap();
    assert!(json.contains("\"type\": \"textEffect\""));
    assert!(json.contains("\"kind\": \"count-up\""));
    assert!(json.contains("\"kind\": \"aurora\""));
    assert!(json.contains("\"kind\": \"cube\""));
    assert!(json.contains("\"autoRotate\": true"));
    assert_eq!(Presentation::from_json(&json).unwrap(), doc);
}

#[test]
fn effect_defaults_fill_missing_fields() {
    let fx: Effect = serde_json::from_str(r#"{"type":"motion","kind":"pulse"}"#).unwrap();
    assert_eq!(
        fx,
        Effect::Motion {
            kind: MotionKind::Pulse,
            speed: 1.0,
            amount: 0.5,
            color: None
        }
    );
    let amb: AmbientEffect = serde_json::from_str(r#"{"kind":"shapes3d"}"#).unwrap();
    assert_eq!(amb.kind, AmbientKind::Shapes3d);
    assert_eq!((amb.speed, amb.density, amb.grain), (1.0, 0.5, false));
    let kf: MotionKeyframe = serde_json::from_str(r#"{"offset":0.5,"x":10}"#).unwrap();
    assert_eq!((kf.scale, kf.opacity, kf.y), (1.0, 1.0, 0.0));
}

#[test]
fn set_slide_ambient_is_undoable() {
    let doc = Presentation::new("앰비언트");
    let sid = doc.slides[0].id.clone();
    let mut ed = Editor::new(doc);
    ed.apply(Command::SetSlideAmbient {
        slide_id: sid.clone(),
        ambient: Some(aurora()),
    })
    .unwrap();
    assert_eq!(ed.doc().slides[0].ambient, Some(aurora()));
    assert!(ed.undo());
    assert_eq!(ed.doc().slides[0].ambient, None);
    assert!(ed.redo());
    assert_eq!(ed.doc().slides[0].ambient, Some(aurora()));
    let cmd: Command = serde_json::from_str(&format!(
        r#"{{"type":"setSlideAmbient","slideId":"{sid}","ambient":null}}"#
    ))
    .unwrap();
    ed.apply(cmd).unwrap();
    assert_eq!(ed.doc().slides[0].ambient, None);
}
