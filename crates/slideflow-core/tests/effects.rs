//! JS 효과 (runtime/effects): 모델 직렬화, 커맨드, 내보내기 모듈 포함 여부.

use pretty_assertions::assert_eq;
use slideflow_core::export::effects::{self, used_modules};
use slideflow_core::export::html::{self, ExportOptions, NoAssets};
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Presentation};

fn text_el(text: &str, effects: Vec<Effect>) -> Element {
    Element {
        lock_aspect: false,
        locked: false,
        web: Default::default(),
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
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        name: None,
        hidden: false,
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
    let cmd: Command = serde_json::from_str(&format!(r#"{{"type":"setSlideAmbient","slideId":"{sid}","ambient":null}}"#)).unwrap();
    ed.apply(cmd).unwrap();
    assert_eq!(ed.doc().slides[0].ambient, None);
}

fn export(doc: &Presentation) -> String {
    html::render_deck(doc, &NoAssets, &ExportOptions::default())
}

fn names(doc: &Presentation) -> Vec<&'static str> {
    used_modules(doc).iter().map(|m| m.name).collect()
}

#[test]
fn no_effects_means_no_effect_modules() {
    let doc = doc_with(vec![], None);
    assert!(names(&doc).is_empty());
    let out = export(&doc);
    assert!(!out.contains("SlideFlowFx"));
    assert!(!out.contains("sf-ambient"));
    assert!(!out.contains("data-fx-"));
}

#[test]
fn only_used_modules_are_inlined() {
    // 앰비언트(2D)만: base + ambient, 3D·텍스트·모션·전환 없음
    let doc = doc_with(vec![], Some(aurora()));
    assert_eq!(names(&doc), vec!["fx-base", "ambient"]);
    let out = export(&doc);
    assert!(out.contains("SlideFlow effects — ambient"));
    assert!(!out.contains("SlideFlow effects — scene3d"));
    assert!(!out.contains("SlideFlow effects — text"));

    let mut doc = doc_with(
        vec![Effect::TextEffect {
            kind: TextEffectKind::SplitLetters,
            stagger_ms: 30,
            duration_ms: 1000,
        }],
        Some(AmbientEffect {
            kind: AmbientKind::Shapes3d,
            ..aurora()
        }),
    );
    doc.slides[0].transition.kind = TransitionKind::Morph;
    assert_eq!(names(&doc), vec!["fx-base", "ambient", "scene3d", "text", "transitions3d"]);

    // 회전 없는 돌출 텍스트는 인라인 그림자만 — 모듈 불필요
    let doc = doc_with(
        vec![Effect::Extrude {
            depth: 4.0,
            color: "#123456".into(),
            spin: false,
        }],
        None,
    );
    assert!(names(&doc).is_empty());
    let out = export(&doc);
    assert!(out.contains("sf-fx-extrude"));
    assert!(out.contains("text-shadow:1px 1px 0 #123456"));
}

#[test]
fn modules_only_with_runtime() {
    let doc = doc_with(vec![], Some(aurora()));
    let out = html::render_deck(
        &doc,
        &NoAssets,
        &ExportOptions {
            include_runtime: false,
            ..Default::default()
        },
    );
    assert!(!out.contains("SlideFlowFx"));
    // 정지 화면은 그대로
    assert!(out.contains("class=\"sf-ambient\""));
}

#[test]
fn ambient_markup_has_static_fallback_and_contract_attrs() {
    let mut a = aurora();
    a.parallax = true;
    a.colors = vec!["#112233".into(), "red;}x{".into()];
    let doc = doc_with(vec![], Some(a));
    let sid = doc.slides[0].id.clone();
    let frag = html::render_slide_fragment(&doc, &sid, &NoAssets).unwrap();
    assert!(frag.contains("data-ambient=\"aurora\""));
    // 잘못된 색은 transparent 로
    assert!(frag.contains("data-ambient-colors=\"#112233,transparent\""));
    assert!(frag.contains("data-ambient-grain"));
    assert!(frag.contains("data-ambient-parallax"));
    assert!(frag.contains("radial-gradient(60% 80% at 15% 10%,#112233"));
    assert!(frag.contains("sf-ambient-grain"));
    // 앰비언트는 요소보다 앞
    assert!(frag.find("sf-ambient").unwrap() < frag.find("data-el-id").unwrap());
    assert_eq!(effects::default_colors(AmbientKind::Snow), &["#ffffff"]);
}

#[test]
fn element_effects_become_data_attributes() {
    let doc = doc_with(
        vec![
            Effect::Motion {
                kind: MotionKind::Glow,
                speed: 2.0,
                amount: 0.8,
                color: Some("#ff0000".into()),
            },
            Effect::Keyframes {
                duration_ms: 1500,
                repeat: false,
                easing: Easing::EaseOut,
                frames: vec![
                    MotionKeyframe {
                        offset: 0.0,
                        x: 0.0,
                        y: 0.0,
                        scale: 1.0,
                        rotate: 0.0,
                        opacity: 0.0,
                    },
                    MotionKeyframe {
                        offset: 1.0,
                        x: 120.5,
                        y: 0.0,
                        scale: 1.0,
                        rotate: 0.0,
                        opacity: 1.0,
                    },
                ],
            },
            Effect::MotionPath {
                points: vec![[0.0, 0.0], [100.0, 50.0]],
                duration_ms: 2000,
                repeat: true,
                auto_rotate: false,
                easing: Easing::Linear,
            },
            Effect::MorphKey { key: "a\"b".into() },
            Effect::Tilt { max_deg: 99.0 },
            Effect::DrawOn { duration_ms: 900 },
        ],
        None,
    );
    let out = export(&doc);
    assert!(
        out.contains("data-fx-motion=\"glow\" data-fx-motion-speed=\"2\" data-fx-motion-amount=\"0.8\" data-fx-motion-color=\"#ff0000\"")
    );
    assert!(out.contains(
        "data-fx-keyframes=\"{&quot;d&quot;:1500,&quot;e&quot;:&quot;ease-out&quot;,&quot;f&quot;:[[0.0,0.0,0.0,1.0,0.0,0.0],[1.0,120.5,0.0,1.0,0.0,1.0]],&quot;r&quot;:false}\""
    ));
    assert!(out.contains("data-fx-path=\"{&quot;a&quot;:false"));
    assert!(out.contains("data-fx-morph=\"a&quot;b\""));
    assert!(out.contains("data-fx-tilt=\"45\""));
    assert!(out.contains("data-fx-draw=\"900\""));
    assert_eq!(names(&doc), vec!["fx-base", "motion", "text"]);
}

#[test]
fn new_transition_names_are_exported() {
    let mut doc = doc_with(vec![], None);
    for (k, n) in [
        (TransitionKind::Morph, "morph"),
        (TransitionKind::Cube, "cube"),
        (TransitionKind::Flip3d, "flip3d"),
        (TransitionKind::Tilt, "tilt"),
    ] {
        doc.slides[0].transition.kind = k;
        assert!(export(&doc).contains(&format!("data-transition=\"{n}\"")));
    }
}
