//! 효과 넓히기: 색·투명·밑줄 강조, 단락별 시퀀스, 새 전환, 반사, 방사형 그라데이션.

use slideflow_core::Presentation;
use slideflow_core::export::html::{self, ExportOptions, NoAssets};
use slideflow_core::model::*;

fn el(content: Content, fill: Fill, effects: Vec<Effect>, animations: Vec<Animation>) -> Element {
    Element {
        lock_aspect: false,
        locked: false,
        web: Default::default(),
        id: "e1".into(),
        frame: Frame {
            x: 100.0,
            y: 100.0,
            w: 600.0,
            h: 300.0,
            rotation: 0.0,
        },
        style: Style { fill, ..Style::default() },
        effects,
        animations,
        content,
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: None,
        name: None,
        hidden: false,
    }
}

fn text(lines: &[&str]) -> Content {
    Content::Text(TextContent {
        paragraphs: lines
            .iter()
            .map(|t| Paragraph {
                runs: vec![Run::plain(*t)],
                ..Default::default()
            })
            .collect(),
        ..Default::default()
    })
}

fn shape(kind: ShapeKind) -> Content {
    Content::Shape {
        shape: kind,
        adjust: vec![],
        flip_h: false,
        flip_v: false,
    }
}

fn anim(preset: AnimPreset) -> Animation {
    Animation {
        preset,
        trigger: AnimTrigger::OnClick,
        delay_ms: 0,
        duration_ms: 500,
        easing: Easing::EaseOut,
        order: 0,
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

fn radial() -> Fill {
    Fill::LinearGradient {
        angle: 90.0,
        stops: vec![
            GradientStop {
                color: "#ffffff".into(),
                offset: 0.0,
            },
            GradientStop {
                color: "#1e88e5".into(),
                offset: 1.0,
            },
        ],
        shape: GradientShape::Radial,
    }
}

fn deck(e: Element) -> Presentation {
    let mut doc = Presentation::new("효과 넓히기");
    doc.slides[0].elements = vec![e];
    doc
}

fn export(doc: &Presentation) -> String {
    html::render_deck(doc, &NoAssets, &ExportOptions::default())
}

#[test]
fn old_animation_and_gradient_json_still_loads() {
    let a: Animation = serde_json::from_str(r#"{"preset":"fade-in","trigger":"on-click","durationMs":500}"#).unwrap();
    assert_eq!(a.color, None);
    assert_eq!(a.amount, None);
    assert_eq!(a.sequence, AnimSequence::AsOne);
    let f: Fill = serde_json::from_str(r##"{"type":"linearGradient","angle":45,"stops":[]}"##).unwrap();
    assert!(matches!(
        f,
        Fill::LinearGradient {
            shape: GradientShape::Linear,
            ..
        }
    ));
    // 기본값은 저장하지 않는다 (옛 버전과 파일이 같게)
    let json = serde_json::to_string(&a).unwrap();
    assert!(!json.contains("sequence") && !json.contains("color") && !json.contains("amount"));
}

#[test]
fn new_options_round_trip() {
    let mut a = anim(AnimPreset::FillColor);
    a.color = Some("#43a047".into());
    a.amount = Some(0.25);
    a.sequence = AnimSequence::ByParagraph;
    let json = serde_json::to_string(&a).unwrap();
    assert!(json.contains("\"preset\":\"fill-color\""));
    assert!(json.contains("\"sequence\":\"by-paragraph\""));
    assert_eq!(serde_json::from_str::<Animation>(&json).unwrap(), a);
    let fx = Effect::Reflection {
        opacity: 0.5,
        size: 0.4,
        gap: 2.0,
    };
    let json = serde_json::to_string(&fx).unwrap();
    assert!(json.contains("\"type\":\"reflection\""));
    assert_eq!(serde_json::from_str::<Effect>(&json).unwrap(), fx);
}

#[test]
fn emphasis_options_reach_the_runtime() {
    let mut a = anim(AnimPreset::FontColor);
    a.color = Some("#1e88e5".into());
    let mut b = anim(AnimPreset::Transparency);
    b.amount = Some(1.7);
    b.order = 1;
    let mut c = anim(AnimPreset::Underline);
    c.sequence = AnimSequence::ByParagraph;
    c.order = 2;
    let out = export(&deck(el(text(&["하나", "둘"]), Fill::None, vec![], vec![a, b, c])));
    assert!(out.contains("data-anim=\"font-color\""));
    assert!(out.contains("&quot;color&quot;:&quot;#1e88e5&quot;"));
    // 투명도는 0..1 로 자른다
    assert!(out.contains("&quot;amount&quot;:1"));
    assert!(out.contains("&quot;seq&quot;:&quot;paragraph&quot;"));
    assert!(out.contains("&quot;preset&quot;:&quot;underline&quot;"));
}

#[test]
fn reflection_and_radial_render() {
    let fx = Effect::Reflection {
        opacity: 0.4,
        size: 0.5,
        gap: 4.0,
    };
    let out = export(&deck(el(shape(ShapeKind::Rect), radial(), vec![fx], vec![])));
    assert!(out.contains("sf-fx-reflection"));
    assert!(out.contains("-webkit-box-reflect:below 4px"));
    assert!(out.contains("radial-gradient(circle farthest-corner at 50% 50%,#ffffff 0%,#1e88e5 100%)"));

    // SVG 로 그리는 도형은 radialGradient 를 쓴다
    let out = export(&deck(el(shape(ShapeKind::Triangle), radial(), vec![], vec![])));
    assert!(out.contains("<radialGradient"));

    // 슬라이드 배경도 방사형
    let mut doc = deck(el(text(&["가"]), Fill::None, vec![], vec![]));
    doc.slides[0].background = Some(Background::LinearGradient {
        angle: 0.0,
        stops: vec![],
        shape: GradientShape::Radial,
    });
    assert!(export(&doc).contains("radial-gradient("));
}

#[test]
fn new_transitions_are_exported() {
    let mut doc = deck(el(text(&["가"]), Fill::None, vec![], vec![]));
    for (k, n) in [
        (TransitionKind::Split, "split"),
        (TransitionKind::Flash, "flash"),
        (TransitionKind::RandomBars, "random-bars"),
        (TransitionKind::Shape, "shape"),
        (TransitionKind::Doors, "doors"),
        (TransitionKind::Gallery, "gallery"),
        (TransitionKind::Pan, "pan"),
        (TransitionKind::Ferris, "ferris"),
        (TransitionKind::Conveyor, "conveyor"),
        (TransitionKind::Rotate, "rotate"),
        (TransitionKind::Window, "window"),
        (TransitionKind::Orbit, "orbit"),
        (TransitionKind::FlyThrough, "fly-through"),
    ] {
        doc.slides[0].transition.kind = k;
        assert!(export(&doc).contains(&format!("data-transition=\"{n}\"")), "{n}");
        let t: TransitionKind = serde_json::from_str(&format!("\"{n}\"")).unwrap();
        assert_eq!(t, k);
    }
    assert!(TransitionKind::Pan.is_dynamic());
    assert!(!TransitionKind::Doors.is_dynamic());
}
