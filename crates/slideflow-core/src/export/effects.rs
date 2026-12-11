//! JS 효과 내보내기 (runtime/effects). DOM 계약은 runtime/README.md "효과 모듈" 절.
//!
//! - 문서가 실제로 쓰는 모듈만 HTML 에 인라인한다 ([`used_modules`]) — 효과가 없으면 0 바이트.
//! - 에디터 캔버스(런타임 JS 없음)에도 보이도록 앰비언트는 정지 화면 배경을, 돌출 텍스트는
//!   그림자를 인라인 스타일로 함께 출력한다.

use std::fmt::Write as _;

use serde_json::json;

use super::html::{color, esc_attr, linear_gradient, num};
use crate::model::*;

macro_rules! fx_file {
    ($name:literal) => {
        include_str!(concat!(env!("OUT_DIR"), "/effects/", $name))
    };
}

/// 선택형 효과 모듈 하나 (JS + CSS).
#[derive(Debug, PartialEq, Eq)]
pub struct FxModule {
    pub name: &'static str,
    pub js: &'static str,
    pub css: &'static str,
}

pub const BASE: FxModule = FxModule {
    name: "fx-base",
    js: fx_file!("fx-base.js"),
    css: "",
};
pub const AMBIENT: FxModule = FxModule {
    name: "ambient",
    js: fx_file!("ambient.js"),
    css: fx_file!("ambient.css"),
};
pub const SCENE3D: FxModule = FxModule {
    name: "scene3d",
    js: fx_file!("scene3d.js"),
    css: "",
};
pub const MOTION: FxModule = FxModule {
    name: "motion",
    js: fx_file!("motion.js"),
    css: fx_file!("motion.css"),
};
pub const TEXT: FxModule = FxModule {
    name: "text",
    js: fx_file!("text.js"),
    css: fx_file!("text.css"),
};
pub const MODEL3D: FxModule = FxModule {
    name: "model3d",
    js: fx_file!("model3d.js"),
    css: fx_file!("model3d.css"),
};
pub const INTERACT: FxModule = FxModule {
    name: "interact",
    js: fx_file!("interact.js"),
    css: fx_file!("interact.css"),
};
pub const TRANSITIONS3D: FxModule = FxModule {
    name: "transitions3d",
    js: fx_file!("transitions3d.js"),
    css: fx_file!("transitions3d.css"),
};

/// 문서가 쓰는 효과 모듈 (인라인 순서대로). 효과가 없으면 빈 목록.
pub fn used_modules(doc: &Presentation) -> Vec<&'static FxModule> {
    let (mut ambient, mut scene3d, mut motion, mut text, mut trans) = (false, false, false, false, false);
    let mut model = false;
    let mut interact = false;
    for s in &doc.slides {
        if let Some(a) = &s.ambient {
            ambient = true;
            scene3d |= matches!(a.kind, AmbientKind::Shapes3d | AmbientKind::Particles3d);
        }
        trans |= matches!(
            s.transition.kind,
            TransitionKind::Morph | TransitionKind::Cube | TransitionKind::Flip3d | TransitionKind::Tilt
        );
        model |= s.elements.iter().any(|e| matches!(e.content, Content::Model3d(_)));
        interact |= s.elements.iter().any(|e| e.start_hidden || !e.interactions.is_empty());
        for fx in s.elements.iter().flat_map(|e| &e.effects) {
            match fx {
                Effect::Motion { .. }
                | Effect::Keyframes { .. }
                | Effect::MotionPath { .. }
                | Effect::Tilt { .. }
                | Effect::Extrude { spin: true, .. } => motion = true,
                Effect::TextEffect { .. } | Effect::DrawOn { .. } => text = true,
                _ => {}
            }
        }
    }
    let picked: Vec<&'static FxModule> = [
        (ambient, &AMBIENT),
        (scene3d, &SCENE3D),
        (motion, &MOTION),
        (text, &TEXT),
        (trans, &TRANSITIONS3D),
        (model, &MODEL3D),
        (interact, &INTERACT),
    ]
    .into_iter()
    .filter_map(|(on, m)| on.then_some(m))
    .collect();
    if picked.is_empty() {
        return picked;
    }
    std::iter::once(&BASE).chain(picked).collect()
}

pub(crate) fn push_css(out: &mut String, doc: &Presentation) {
    for m in used_modules(doc) {
        if !m.css.is_empty() {
            out.push('\n');
            out.push_str(m.css);
        }
    }
}

pub(crate) fn push_js(out: &mut String, doc: &Presentation) {
    let js = effects_js(doc);
    if js.is_empty() {
        return;
    }
    out.push_str("<script>\n");
    out.push_str(&js.replace("</script", "<\\/script"));
    out.push_str("</script>\n");
}

/// 문서가 쓰는 효과 모듈 JS 를 이어 붙인 것 (없으면 빈 문자열). zip 내보내기는 `js/effects.js` 로 쓴다.
pub(crate) fn effects_js(doc: &Presentation) -> String {
    let mut out = String::new();
    for m in used_modules(doc) {
        out.push_str(m.js);
        out.push('\n');
    }
    out
}

// ---------- 슬라이드 앰비언트 ----------

/// 종류별 기본 색.
pub fn default_colors(kind: AmbientKind) -> &'static [&'static str] {
    match kind {
        AmbientKind::Gradient => &["#ff6b6b", "#7f5af0", "#2cb67d", "#3da9fc"],
        AmbientKind::Aurora => &["#2cb67d", "#7f5af0", "#3da9fc", "#ff8ba7"],
        AmbientKind::Mesh => &["#ffd6e0", "#c3f0ca", "#cde7ff", "#e9d8ff"],
        AmbientKind::Dots => &["#7f5af0", "#3da9fc"],
        AmbientKind::Snow => &["#ffffff"],
        AmbientKind::Bokeh => &["#ffd166", "#ff8ba7", "#7f5af0", "#3da9fc"],
        AmbientKind::Stars => &["#ffffff", "#cde7ff", "#ffe8a3"],
        AmbientKind::Confetti => &["#ff6b6b", "#ffd166", "#2cb67d", "#3da9fc", "#7f5af0"],
        AmbientKind::Grain => &["#000000"],
        AmbientKind::Shapes3d => &["#7f5af0", "#2cb67d", "#3da9fc", "#ff8ba7"],
        AmbientKind::Particles3d => &["#3da9fc", "#7f5af0", "#ffffff"],
    }
}

fn kind_name(k: AmbientKind) -> &'static str {
    match k {
        AmbientKind::Gradient => "gradient",
        AmbientKind::Aurora => "aurora",
        AmbientKind::Mesh => "mesh",
        AmbientKind::Dots => "dots",
        AmbientKind::Snow => "snow",
        AmbientKind::Bokeh => "bokeh",
        AmbientKind::Stars => "stars",
        AmbientKind::Confetti => "confetti",
        AmbientKind::Grain => "grain",
        AmbientKind::Shapes3d => "shapes3d",
        AmbientKind::Particles3d => "particles3d",
    }
}

/// 노이즈 텍스처 (SVG feTurbulence, 인라인 data URI).
const GRAIN_URL: &str = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

/// `<div class="sf-ambient">` — 슬라이드 배경 이미지 다음, 요소 앞.
pub(crate) fn render_ambient(out: &mut String, slide: &Slide) {
    let Some(a) = &slide.ambient else { return };
    let colors: Vec<String> = if a.colors.is_empty() {
        default_colors(a.kind).iter().map(|c| c.to_string()).collect()
    } else {
        a.colors.iter().map(|c| color(c)).collect()
    };
    let c = |i: usize| colors[i % colors.len()].as_str();
    // 정지 화면 (에디터 캔버스·reduced-motion·JS 없음)
    let bg = match a.kind {
        AmbientKind::Gradient => {
            let stops: Vec<GradientStop> = colors
                .iter()
                .enumerate()
                .map(|(i, col)| GradientStop {
                    color: col.clone(),
                    offset: i as f32 / (colors.len().max(2) - 1) as f32,
                })
                .collect();
            format!("background:{};", linear_gradient(120.0, &stops))
        }
        AmbientKind::Aurora => format!(
            "background:radial-gradient(60% 80% at 15% 10%,{} 0%,transparent 65%),radial-gradient(55% 75% at 85% 15%,{} 0%,transparent 65%),radial-gradient(70% 60% at 50% 110%,{} 0%,transparent 70%),#070b1a;",
            c(0),
            c(1),
            c(2)
        ),
        AmbientKind::Mesh => format!(
            "background:radial-gradient(at 0% 0%,{} 0,transparent 60%),radial-gradient(at 100% 0%,{} 0,transparent 60%),radial-gradient(at 0% 100%,{} 0,transparent 60%),radial-gradient(at 100% 100%,{} 0,transparent 60%),{};",
            c(0),
            c(1),
            c(2),
            c(3),
            c(0)
        ),
        AmbientKind::Stars => "background:linear-gradient(#04060f,#0d1533 70%,#1b1f4a);".into(),
        AmbientKind::Shapes3d | AmbientKind::Particles3d => "background:radial-gradient(circle at 50% 40%,#1a1f3a,#05060d 75%);".into(),
        _ => String::new(),
    };
    let _ = write!(
        out,
        "<div class=\"sf-ambient\" aria-hidden=\"true\" data-ambient=\"{}\" data-ambient-colors=\"{}\" data-ambient-speed=\"{}\" data-ambient-density=\"{}\"",
        kind_name(a.kind),
        esc_attr(&colors.join(",")),
        num(a.speed.clamp(0.1, 10.0)),
        num(a.density.clamp(0.0, 1.0))
    );
    if a.grain {
        out.push_str(" data-ambient-grain");
    }
    if a.parallax {
        out.push_str(" data-ambient-parallax");
    }
    let _ = write!(
        out,
        " style=\"{}\">",
        esc_attr(&format!("position:absolute;inset:0;overflow:hidden;pointer-events:none;{bg}"))
    );
    // 입자류의 정지 화면 힌트 (런타임이 돌면 CSS 가 숨긴다)
    if matches!(
        a.kind,
        AmbientKind::Dots
            | AmbientKind::Snow
            | AmbientKind::Bokeh
            | AmbientKind::Stars
            | AmbientKind::Confetti
            | AmbientKind::Shapes3d
            | AmbientKind::Particles3d
    ) {
        let (r, gap) = match a.kind {
            AmbientKind::Bokeh => (40, 260),
            AmbientKind::Confetti => (5, 90),
            AmbientKind::Stars | AmbientKind::Particles3d => (2, 70),
            _ => (3, 80),
        };
        let _ = write!(
            out,
            "<div class=\"sf-ambient-static\" style=\"{}\"></div>",
            esc_attr(&format!(
                "position:absolute;inset:0;opacity:.45;background:radial-gradient(circle,{} {r}px,transparent {}px) 0 0/{gap}px {gap}px,radial-gradient(circle,{} {r}px,transparent {}px) {}px {}px/{gap}px {gap}px;",
                c(0),
                r + 1,
                c(1),
                r + 1,
                gap / 2,
                gap / 2
            ))
        );
    }
    if a.grain || a.kind == AmbientKind::Grain {
        let _ = write!(
            out,
            "<div class=\"sf-ambient-grain\" style=\"{}\"></div>",
            esc_attr(&format!(
                "position:absolute;inset:-10%;opacity:.22;mix-blend-mode:overlay;background:{GRAIN_URL};"
            ))
        );
    }
    out.push_str("</div>\n");
}

// ---------- 요소 효과 ----------

fn motion_name(k: MotionKind) -> &'static str {
    match k {
        MotionKind::Float => "float",
        MotionKind::Pulse => "pulse",
        MotionKind::Glow => "glow",
        MotionKind::Spin => "spin",
        MotionKind::Sway => "sway",
    }
}

fn text_name(k: TextEffectKind) -> &'static str {
    match k {
        TextEffectKind::SplitLetters => "split-letters",
        TextEffectKind::SplitWords => "split-words",
        TextEffectKind::Typewriter => "typewriter",
        TextEffectKind::Scramble => "scramble",
        TextEffectKind::CountUp => "count-up",
    }
}

fn easing_name(e: Easing) -> &'static str {
    match e {
        Easing::Linear => "linear",
        Easing::Ease => "ease",
        Easing::EaseIn => "ease-in",
        Easing::EaseOut => "ease-out",
        Easing::EaseInOut => "ease-in-out",
    }
}

fn r2(v: f32) -> serde_json::Value {
    if !v.is_finite() {
        return json!(0);
    }
    json!((v * 100.0).round() / 100.0)
}

/// 요소의 JS 효과를 `data-fx-*` 속성(+ 필요하면 클래스·인라인 CSS)으로.
pub(crate) fn element_fx(fx: &Effect, attrs: &mut String, css: &mut String, classes: &mut Vec<&'static str>) {
    match fx {
        Effect::Motion {
            kind,
            speed,
            amount,
            color: c,
        } => {
            if attrs.contains("data-fx-motion=") {
                return; // 요소당 상시 모션 1개
            }
            let _ = write!(
                attrs,
                " data-fx-motion=\"{}\" data-fx-motion-speed=\"{}\" data-fx-motion-amount=\"{}\"",
                motion_name(*kind),
                num(speed.clamp(0.1, 10.0)),
                num(amount.clamp(0.0, 1.0))
            );
            if let Some(c) = c {
                let _ = write!(attrs, " data-fx-motion-color=\"{}\"", esc_attr(&color(c)));
            }
        }
        Effect::TextEffect {
            kind,
            stagger_ms,
            duration_ms,
        } => {
            let _ = write!(
                attrs,
                " data-fx-text=\"{}\" data-fx-text-stagger=\"{stagger_ms}\" data-fx-text-duration=\"{duration_ms}\"",
                text_name(*kind)
            );
        }
        Effect::DrawOn { duration_ms } => {
            let _ = write!(attrs, " data-fx-draw=\"{duration_ms}\"");
        }
        Effect::Keyframes {
            duration_ms,
            repeat,
            easing,
            frames,
        } => {
            let f: Vec<_> = frames
                .iter()
                .take(8)
                .map(|k| {
                    json!([
                        r2(k.offset.clamp(0.0, 1.0)),
                        r2(k.x),
                        r2(k.y),
                        r2(k.scale),
                        r2(k.rotate),
                        r2(k.opacity.clamp(0.0, 1.0))
                    ])
                })
                .collect();
            let v = json!({ "d": duration_ms, "r": repeat, "e": easing_name(*easing), "f": f });
            let _ = write!(attrs, " data-fx-keyframes=\"{}\"", esc_attr(&v.to_string()));
        }
        Effect::MotionPath {
            points,
            duration_ms,
            repeat,
            auto_rotate,
            easing,
        } => {
            let p: Vec<_> = points.iter().take(64).map(|q| json!([r2(q[0]), r2(q[1])])).collect();
            let v = json!({ "d": duration_ms, "r": repeat, "a": auto_rotate, "e": easing_name(*easing), "p": p });
            let _ = write!(attrs, " data-fx-path=\"{}\"", esc_attr(&v.to_string()));
        }
        Effect::MorphKey { key } => {
            if !key.is_empty() {
                let _ = write!(attrs, " data-fx-morph=\"{}\"", esc_attr(key));
            }
        }
        Effect::Tilt { max_deg } => {
            let _ = write!(attrs, " data-fx-tilt=\"{}\"", num(max_deg.clamp(1.0, 45.0)));
        }
        Effect::Extrude { depth, color: c, spin } => {
            classes.push("sf-fx-extrude");
            let c = color(c);
            let depth = depth.clamp(1.0, 40.0).round() as u32;
            let mut shadow: Vec<String> = (1..=depth).map(|i| format!("{i}px {i}px 0 {c}")).collect();
            shadow.push(format!("{0}px {0}px {1}px rgba(0,0,0,.35)", depth + 2, depth * 2));
            let _ = write!(css, "text-shadow:{};", shadow.join(","));
            if *spin {
                attrs.push_str(" data-fx-extrude=\"spin\"");
            }
        }
        // CSS 프리셋(glass/neon/gradientText/textOutline/textShadow 등)은 html.rs 가 처리
        _ => {}
    }
}
