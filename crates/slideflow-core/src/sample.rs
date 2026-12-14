//! 데모 문서. CLI `slideflow new --sample`, 테스트, 에디터 첫 실행 화면에서 사용.

use crate::model::*;

fn text(paragraphs: Vec<Paragraph>, v: VerticalAlign) -> Content {
    Content::Text(TextContent {
        paragraphs,
        vertical_align: v,
        ..Default::default()
    })
}

fn para(runs: Vec<Run>, align: TextAlign) -> Paragraph {
    Paragraph {
        runs,
        align,
        list: None,
        line_height: None,
        ..Default::default()
    }
}

fn styled(t: &str, size: f32, color: &str, bold: bool) -> Run {
    Run {
        text: t.into(),
        size: Some(size),
        color: Some(color.into()),
        bold,
        ..Default::default()
    }
}

fn anim(preset: AnimPreset, trigger: AnimTrigger, delay_ms: u32) -> Animation {
    Animation {
        preset,
        trigger,
        delay_ms,
        duration_ms: 700,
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

fn stops(a: &str, b: &str) -> Vec<GradientStop> {
    vec![
        GradientStop {
            color: a.into(),
            offset: 0.0,
        },
        GradientStop {
            color: b.into(),
            offset: 1.0,
        },
    ]
}

pub fn demo() -> Presentation {
    let mut p = Presentation::new("SlideFlow 데모");
    let s1 = p.slides[0].id.clone();
    let s2 = p.next_id("s");
    let ids: Vec<Id> = (0..6).map(|_| p.next_id("e")).collect();

    {
        let slide = p.slide_mut(&s1).unwrap();
        slide.background = Some(Background::LinearGradient {
            angle: 135.0,
            stops: stops("#0f172a", "#4338ca"),
            shape: Default::default(),
        });
        slide.notes = "첫 슬라이드: SlideFlow 소개".into();
        slide.elements = vec![
            Element {
                lock_aspect: false,
                locked: false,
                web: Default::default(),
                id: ids[0].clone(),
                frame: Frame {
                    x: 1240.0,
                    y: 120.0,
                    w: 520.0,
                    h: 520.0,
                    rotation: 0.0,
                },
                style: Style {
                    fill: Fill::LinearGradient {
                        angle: 45.0,
                        stops: stops("#f472b6", "#f59e0b"),
                        shape: Default::default(),
                    },
                    blur: 60.0,
                    opacity: 0.8,
                    ..Default::default()
                },
                effects: vec![],
                animations: vec![],
                content: Content::Shape {
                    shape: ShapeKind::Ellipse,
                    adjust: vec![],
                    flip_h: false,
                    flip_v: false,
                },
                interactions: vec![],
                start_hidden: false,
                anchor: None,
                placeholder: None,
                name: None,
                hidden: false,
            },
            Element {
                lock_aspect: false,
                locked: false,
                web: Default::default(),
                id: ids[1].clone(),
                frame: Frame {
                    x: 160.0,
                    y: 300.0,
                    w: 1100.0,
                    h: 480.0,
                    rotation: 0.0,
                },
                style: Style {
                    radius: 32.0,
                    border: Some(Border {
                        width: 1.0,
                        color: "rgba(255,255,255,0.35)".into(),
                        style: BorderStyle::Solid,
                    }),
                    ..Default::default()
                },
                effects: vec![Effect::Glass {
                    tint: "rgba(255,255,255,0.12)".into(),
                    blur: 24.0,
                }],
                animations: vec![anim(AnimPreset::ZoomIn, AnimTrigger::AfterPrevious, 0)],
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
                name: None,
                hidden: false,
            },
            Element {
                lock_aspect: false,
                locked: false,
                web: Default::default(),
                id: ids[2].clone(),
                frame: Frame {
                    x: 220.0,
                    y: 360.0,
                    w: 980.0,
                    h: 200.0,
                    rotation: 0.0,
                },
                style: Style::default(),
                effects: vec![Effect::GradientText {
                    angle: 90.0,
                    stops: stops("#ffffff", "#a5b4fc"),
                }],
                animations: vec![anim(AnimPreset::SlideInUp, AnimTrigger::AfterPrevious, 100)],
                content: text(
                    vec![para(vec![styled("SlideFlow", 140.0, "#ffffff", true)], TextAlign::Left)],
                    VerticalAlign::Middle,
                ),
                interactions: vec![],
                start_hidden: false,
                anchor: None,
                placeholder: None,
                name: None,
                hidden: false,
            },
            Element {
                lock_aspect: false,
                locked: false,
                web: Default::default(),
                id: ids[3].clone(),
                frame: Frame {
                    x: 220.0,
                    y: 580.0,
                    w: 980.0,
                    h: 140.0,
                    rotation: 0.0,
                },
                style: Style::default(),
                effects: vec![],
                animations: vec![anim(AnimPreset::FadeIn, AnimTrigger::OnClick, 0)],
                content: text(
                    vec![para(
                        vec![
                            styled("드래그 앤 드롭으로 만들고, ", 44.0, "#e0e7ff", false),
                            styled("HTML로 내보내기", 44.0, "#fde68a", true),
                        ],
                        TextAlign::Left,
                    )],
                    VerticalAlign::Top,
                ),
                interactions: vec![],
                start_hidden: false,
                anchor: None,
                placeholder: None,
                name: None,
                hidden: false,
            },
        ];
    }

    let mut slide2 = Slide::new(s2);
    slide2.background = Some(Background::Solid { color: "#f8fafc".into() });
    slide2.transition = Transition {
        kind: TransitionKind::Slide,
        duration_ms: 600,
        easing: Easing::EaseInOut,
        ..Default::default()
    };
    slide2.elements = vec![
        Element {
            lock_aspect: false,
            locked: false,
            web: Default::default(),
            id: ids[4].clone(),
            frame: Frame {
                x: 160.0,
                y: 120.0,
                w: 1600.0,
                h: 160.0,
                rotation: 0.0,
            },
            style: Style::default(),
            effects: vec![],
            animations: vec![],
            content: text(
                vec![para(vec![styled("쉬운 애니메이션", 88.0, "#0f172a", true)], TextAlign::Left)],
                VerticalAlign::Middle,
            ),
            interactions: vec![],
            start_hidden: false,
            anchor: None,
            placeholder: None,
            name: None,
            hidden: false,
        },
        Element {
            lock_aspect: false,
            locked: false,
            web: Default::default(),
            id: ids[5].clone(),
            frame: Frame {
                x: 160.0,
                y: 320.0,
                w: 1600.0,
                h: 600.0,
                rotation: 0.0,
            },
            style: Style {
                fill: Fill::Solid { color: "#ffffff".into() },
                radius: 24.0,
                shadow: Some(Shadow {
                    x: 0.0,
                    y: 20.0,
                    blur: 60.0,
                    spread: 0.0,
                    color: "rgba(15,23,42,0.15)".into(),
                }),
                ..Default::default()
            },
            effects: vec![],
            animations: vec![anim(AnimPreset::BlurIn, AnimTrigger::OnClick, 0)],
            content: text(
                [
                    "클릭 시 / 이전과 함께 / 이전 후 트리거",
                    "프리셋: 페이드, 슬라이드 인, 줌, 블러 인, 타이핑",
                    "글래스·네온·그라디언트 텍스트 효과",
                ]
                .into_iter()
                .map(|t| Paragraph {
                    runs: vec![styled(t, 48.0, "#334155", false)],
                    align: TextAlign::Left,
                    list: Some(ListKind::Bullet),
                    line_height: None,
                    ..Default::default()
                })
                .collect(),
                VerticalAlign::Middle,
            ),
            interactions: vec![],
            start_hidden: false,
            anchor: None,
            placeholder: None,
            name: None,
            hidden: false,
        },
    ];
    p.slides.push(slide2);
    p
}
