//! 슬라이드·요소·글꼴·그라디언트·효과 CSS 및 이스케이프 헬퍼.

use std::collections::BTreeSet;
use std::fmt::Write as _;

use crate::export::shapes;
use crate::model::*;

use super::{AssetResolver, SystemFontFile};

/// 문서마다 달라지는 CSS: 가져온 글꼴·PC 글꼴 `@font-face` 와 테마 글꼴 변수.
/// 단일 HTML 은 런타임 CSS 뒤에, zip 내보내기는 `css/style.css` 앞에 넣는다.
pub(crate) fn deck_css(doc: &Presentation, assets: &dyn AssetResolver, system_fonts: &[SystemFontFile]) -> String {
    let mut out = String::new();
    push_font_faces(&mut out, doc, assets, system_fonts);
    let _ = writeln!(
        out,
        ".sf-deck{{--sf-font-heading:{};--sf-font-body:{};font-family:var(--sf-font-body)}}",
        font_stack(&doc.theme.fonts.heading),
        font_stack(&doc.theme.fonts.body)
    );
    out
}

/// `<script>` 안에 넣을 사용자 JS 에서 `</script` 를 깨뜨린다 (대소문자 무시).
pub(crate) fn escape_script_close(js: &str) -> String {
    let lower = js.to_ascii_lowercase();
    let mut out = String::with_capacity(js.len());
    let mut last = 0;
    for (i, _) in lower.match_indices("</script") {
        out.push_str(&js[last..i]);
        out.push_str("<\\/");
        last = i + 2;
    }
    out.push_str(&js[last..]);
    out
}

/// `<style>` 안에 넣을 사용자 CSS 에서 `</style` 을 깨뜨린다 (대소문자 무시).
pub(crate) fn escape_style_close(css: &str) -> String {
    let lower = css.to_ascii_lowercase();
    let mut out = String::with_capacity(css.len());
    let mut last = 0;
    for (i, _) in lower.match_indices("</style") {
        out.push_str(&css[last..i]);
        out.push_str("<\\/");
        last = i + 2;
    }
    out.push_str(&css[last..]);
    out
}

/// 테마 글꼴 변수·기본 글자색. 섹션에 두어 캔버스 조각과 내보낸 덱이 같게 보인다.
pub(super) fn theme_css(theme: &Theme) -> String {
    let mut s = format!(
        "--sf-font-heading:{};--sf-font-body:{};font-family:var(--sf-font-body);",
        font_stack(&theme.fonts.heading),
        font_stack(&theme.fonts.body)
    );
    if let Some(c) = theme.colors.first() {
        let _ = write!(s, "color:{};", color(c));
    }
    s
}

/// 오토 레이아웃 프레임의 CSS (layout.rs 계산과 같은 규칙).
pub(super) fn layout_css(css: &mut String, l: &AutoLayout) {
    // 간격 토큰에 연결했으면 CSS 변수로 (값은 layout.rs 계산과 같다)
    let len = |v: f32, token: &str| {
        if token.is_empty() {
            format!("{}px", num(v))
        } else {
            format!("var(--{token})")
        }
    };
    let [pt, pr, pb, pl] = l.padding;
    if l.tokens.padding.is_empty() {
        let _ = write!(css, "padding:{}px {}px {}px {}px;", num(pt), num(pr), num(pb), num(pl));
    } else {
        let _ = write!(css, "padding:var(--{});", l.tokens.padding);
    }
    let (gap, cross) = (len(l.gap, &l.tokens.gap), len(l.cross_gap, &l.tokens.cross_gap));
    let items = match l.align {
        LayoutAlign::Start => "flex-start",
        LayoutAlign::Center => "center",
        LayoutAlign::End => "flex-end",
    };
    match l.mode {
        LayoutMode::Row | LayoutMode::Column => {
            let row = l.mode == LayoutMode::Row;
            let justify = match l.justify {
                LayoutJustify::Start => "flex-start",
                LayoutJustify::Center => "center",
                LayoutJustify::End => "flex-end",
                LayoutJustify::SpaceBetween => "space-between",
            };
            // CSS gap 은 "행 간격 열 간격" 순서
            let (rg, cg) = if row { (&cross, &gap) } else { (&gap, &cross) };
            let _ = write!(
                css,
                "display:flex;flex-direction:{};flex-wrap:{};gap:{rg} {cg};justify-content:{justify};align-items:{items};align-content:flex-start;",
                if row { "row" } else { "column" },
                if l.wrap { "wrap" } else { "nowrap" },
            );
        }
        LayoutMode::Grid => {
            let justify = match l.justify {
                LayoutJustify::Center => "center",
                LayoutJustify::End => "end",
                LayoutJustify::Start | LayoutJustify::SpaceBetween => "start",
            };
            let _ = write!(
                css,
                "display:grid;grid-template-columns:repeat({},minmax(0,1fr));column-gap:{gap};row-gap:{cross};justify-items:{justify};align-items:{};align-content:start;",
                l.columns.max(1),
                match l.align {
                    LayoutAlign::Start => "start",
                    LayoutAlign::Center => "center",
                    LayoutAlign::End => "end",
                },
            );
        }
        LayoutMode::None => {}
    }
}

/// 오토 레이아웃 자식의 크기 CSS. 위치는 부모가 정하므로 left/top 은 없다.
pub(super) fn flow_item_css(el: &Element, parent: &AutoLayout) -> String {
    let f = &el.frame;
    let item = el.web.item;
    let fill_w = item.width == SizeMode::Fill;
    let fill_h = item.height == SizeMode::Fill;
    let mut s = String::new();
    match parent.mode {
        LayoutMode::Grid => {
            if fill_w {
                s.push_str("justify-self:stretch;");
            } else {
                let _ = write!(s, "width:{}px;", num(f.w));
            }
            if fill_h {
                s.push_str("align-self:stretch;");
            } else {
                let _ = write!(s, "height:{}px;", num(f.h));
            }
        }
        _ => {
            let row = parent.mode == LayoutMode::Row;
            let (main_fill, cross_fill) = if row { (fill_w, fill_h) } else { (fill_h, fill_w) };
            let (main_prop, cross_prop) = if row { ("width", "height") } else { ("height", "width") };
            let (main_v, cross_v) = if row { (f.w, f.h) } else { (f.h, f.w) };
            // 줄바꿈하면 주축 채우기는 고정 (layout.rs 와 같음)
            if main_fill && !parent.wrap {
                let _ = write!(s, "flex:1 1 0;min-{main_prop}:0;");
            } else {
                let _ = write!(s, "{main_prop}:{}px;flex-shrink:0;", num(main_v));
            }
            if cross_fill {
                s.push_str("align-self:stretch;");
            } else {
                let _ = write!(s, "{cross_prop}:{}px;", num(cross_v));
            }
        }
    }
    if f.rotation != 0.0 {
        let _ = write!(s, "transform:rotate({}deg);", num(f.rotation));
    }
    s
}

pub(super) fn frame_css(f: &Frame) -> String {
    let mut s = format!("left:{}px;top:{}px;width:{}px;height:{}px;", num(f.x), num(f.y), num(f.w), num(f.h));
    if f.rotation != 0.0 {
        let _ = write!(s, "transform:rotate({}deg);", num(f.rotation));
    }
    s
}

/// SVG 로 그리는 도형인지 (사각형·타원 등 CSS 로 그리는 도형이 아닌 것)
pub(super) fn is_svg_shape(el: &Element) -> bool {
    matches!(&el.content, Content::Shape { shape, adjust, .. } if !shapes::css_drawn(*shape, adjust))
        || matches!(&el.content, Content::Path(_))
}

/// 그림 채우기의 에셋과 주소 (채울 수 없는 요소·없는 에셋이면 None)
pub(super) fn fill_image<'a>(doc: &'a Presentation, el: &Element, assets: &dyn AssetResolver) -> Option<(&'a Asset, String, ImageFit)> {
    let Fill::Image { asset_id, fit } = &el.style.fill else {
        return None;
    };
    let fillable = matches!(&el.content, Content::Text(_))
        || matches!(&el.content, Content::Shape { shape, .. } if *shape != ShapeKind::Line)
        || matches!(&el.content, Content::Path(p) if p.has_fill());
    if !fillable {
        return None;
    }
    let asset = doc.asset(asset_id)?;
    Some((asset, assets.url(asset)?, *fit))
}

/// 그림 보정을 `<img>` 인라인 스타일 뒤에 붙일 `;filter:…` (없으면 빈 문자열)
pub(super) fn picture_filter_css(effects: &[Effect]) -> String {
    match Effect::picture_filter(effects) {
        Some(f) => format!(";filter:{}", esc_attr(&f)),
        None => String::new(),
    }
}

pub(super) fn style_css(css: &mut String, st: &Style, content: &Content) {
    // SVG 로 그리는 도형: 채우기·테두리·그림자는 SVG 쪽 (그림자는 drop-shadow)
    // 도형 모양으로 오린 그림도 같다: 사각 배경·테두리 대신 오린 모양을 따른다 (테두리는 SVG 로 덧그림)
    let svg_shape = matches!(content, Content::Shape { shape, adjust, .. } if !shapes::css_drawn(*shape, adjust))
        || matches!(content, Content::Image { mask: Some(_), .. })
        || matches!(content, Content::Path(_));
    if !svg_shape {
        match &st.fill {
            Fill::None => {}
            Fill::Solid { color: c } => {
                let _ = write!(css, "background:{};", color(c));
            }
            Fill::LinearGradient { angle, stops, shape } => {
                let _ = write!(css, "background:{};", gradient_css(*angle, stops, *shape));
            }
            // 그림 채우기는 요소 첫 자식 <img class="sf-fill-img"> 로 그린다 (render_fill_image).
            Fill::Image { .. } => {}
        }
        if let Some(b) = st.border.as_ref() {
            let style = match b.style {
                BorderStyle::Solid => "solid",
                BorderStyle::Dashed => "dashed",
                BorderStyle::Dotted => "dotted",
            };
            let _ = write!(css, "border:{}px {style} {};", num(b.width), color(&b.color));
        }
        if matches!(
            content,
            Content::Shape {
                shape: ShapeKind::Ellipse,
                ..
            }
        ) {
            css.push_str("border-radius:50%;");
        } else if st.radius > 0.0 {
            let _ = write!(css, "border-radius:{}px;", num(st.radius));
        }
    }
    let mut filters = vec![];
    if let Some(sh) = &st.shadow {
        if svg_shape {
            filters.push(format!(
                "drop-shadow({}px {}px {}px {})",
                num(sh.x),
                num(sh.y),
                num(sh.blur),
                color(&sh.color)
            ));
        } else {
            let _ = write!(
                css,
                "box-shadow:{}px {}px {}px {}px {};",
                num(sh.x),
                num(sh.y),
                num(sh.blur),
                num(sh.spread),
                color(&sh.color)
            );
        }
    }
    if st.opacity < 1.0 {
        let _ = write!(css, "opacity:{};", num(st.opacity.clamp(0.0, 1.0)));
    }
    if st.blur > 0.0 {
        filters.push(format!("blur({}px)", num(st.blur)));
    }
    if !filters.is_empty() {
        let _ = write!(css, "filter:{};", filters.join(" "));
    }
    if st.backdrop_blur > 0.0 {
        let _ = write!(
            css,
            "backdrop-filter:blur({0}px);-webkit-backdrop-filter:blur({0}px);",
            num(st.backdrop_blur)
        );
    }
}

pub(super) fn background_css(bg: &Background) -> String {
    match bg {
        Background::Solid { color: c } => format!("background:{};", color(c)),
        Background::LinearGradient { angle, stops, shape } => format!("background:{};", gradient_css(*angle, stops, *shape)),
        Background::Image { .. } => "background:#000;".into(),
    }
}

/// 선형 또는 방사형 그라데이션 CSS.
pub(crate) fn gradient_css(angle: f32, stops: &[GradientStop], shape: GradientShape) -> String {
    match shape {
        GradientShape::Linear => linear_gradient(angle, stops),
        GradientShape::Radial => radial_gradient(stops),
    }
}

/// 가운데에서 가장 먼 모서리까지 퍼지는 원형 그라데이션.
pub(crate) fn radial_gradient(stops: &[GradientStop]) -> String {
    let mut s = String::from("radial-gradient(circle farthest-corner at 50% 50%");
    for st in stops {
        let _ = write!(s, ",{} {}%", color(&st.color), num(st.offset.clamp(0.0, 1.0) * 100.0));
    }
    s.push(')');
    s
}

/// 반사: 요소 아래에 거울상을 그린다 (`-webkit-box-reflect`, Chromium·WebKit). 아래쪽일수록 옅어진다.
pub(crate) fn reflection_css(opacity: f32, size: f32, gap: f32) -> String {
    let fin = |v: f32, lo: f32, hi: f32, d: f32| if v.is_finite() { v.clamp(lo, hi) } else { d };
    let o = fin(opacity, 0.0, 1.0, 0.5);
    let size = fin(size, 0.0, 1.0, 0.5);
    let gap = fin(gap, 0.0, 2000.0, 0.0);
    // 마스크는 뒤집기 전 좌표: 요소 아래쪽(이음매 쪽)이 진하고 위로 갈수록 투명
    format!(
        "-webkit-box-reflect:below {}px linear-gradient(transparent,transparent {}%,rgba(255,255,255,{}));",
        num(gap),
        num((1.0 - size) * 100.0),
        num(o)
    )
}

pub(crate) fn linear_gradient(angle: f32, stops: &[GradientStop]) -> String {
    let mut s = format!("linear-gradient({}deg", num(angle));
    for st in stops {
        let _ = write!(s, ",{} {}%", color(&st.color), num(st.offset.clamp(0.0, 1.0) * 100.0));
    }
    s.push(')');
    s
}

pub(super) fn font_css_urls(doc: &Presentation) -> BTreeSet<String> {
    let used = used_families(doc);
    [&doc.theme.fonts.heading, &doc.theme.fonts.body]
        .into_iter()
        .filter_map(|f| f.css_url.clone())
        .chain(
            doc.fonts
                .iter()
                .filter(|f| f.source == FontSource::Web && used.contains(&f.family))
                .filter_map(|f| f.css_url.clone()),
        )
        .filter(|u| u.starts_with("https://"))
        .collect()
}

/// 문서 JSON 을 훑어 `font` 로 지정된 글꼴 이름과 모든 글자를 모은다.
fn walk_text(v: &serde_json::Value, families: &mut BTreeSet<String>, chars: &mut std::collections::HashSet<char>) {
    match v {
        serde_json::Value::String(t) => chars.extend(t.chars()),
        serde_json::Value::Array(a) => a.iter().for_each(|x| walk_text(x, families, chars)),
        serde_json::Value::Object(o) => {
            for (k, x) in o {
                if k == "font"
                    && let Some(f) = x.as_str()
                {
                    families.insert(f.to_string());
                }
                walk_text(x, families, chars);
            }
        }
        _ => {}
    }
}

/// 쓰이는 글꼴: 테마 제목·본문 글꼴과 글자마다 고른 글꼴.
fn used_families(doc: &Presentation) -> BTreeSet<String> {
    let mut fams = BTreeSet::new();
    let mut chars = std::collections::HashSet::new();
    walk_text(&serde_json::to_value(&doc.slides).unwrap_or_default(), &mut fams, &mut chars);
    fams.extend(crate::tokens::font_families(doc));
    fams.insert(doc.theme.fonts.heading.family.clone());
    fams.insert(doc.theme.fonts.body.family.clone());
    fams
}

/// 가져온 글꼴·PC 글꼴: 문서에 쓰인 글자만 남긴 WOFF2 를 `@font-face` 로 인라인.
fn push_font_faces(out: &mut String, doc: &Presentation, assets: &dyn AssetResolver, system: &[SystemFontFile]) {
    use base64::Engine as _;
    let mut used = BTreeSet::new();
    let mut chars = crate::fonts::base_chars();
    walk_text(&serde_json::to_value(&doc.slides).unwrap_or_default(), &mut used, &mut chars);
    used.extend(crate::tokens::font_families(doc));
    chars.extend(doc.meta.title.chars());
    used.insert(doc.theme.fonts.heading.family.clone());
    used.insert(doc.theme.fonts.body.family.clone());
    let mut face = |family: &str, weight: u16, italic: bool, bytes: &[u8]| {
        let Some(woff2) = crate::fonts::web_font(bytes, &chars) else {
            return;
        };
        let _ = writeln!(
            out,
            "@font-face{{font-family:{};src:url(data:font/woff2;base64,{}) format('woff2');font-weight:{weight};font-style:{};font-display:swap}}",
            css_font_name(family),
            base64::engine::general_purpose::STANDARD.encode(woff2),
            if italic { "italic" } else { "normal" }
        );
    };
    for f in doc.fonts.iter().filter(|f| used.contains(&f.family)) {
        match f.source {
            FontSource::System => {
                for s in system.iter().filter(|s| s.family == f.family) {
                    face(&f.family, s.weight, s.italic, &s.bytes);
                }
            }
            FontSource::File => {
                for file in &f.files {
                    if let Some(bytes) = doc.asset(&file.asset_id).and_then(|a| assets.bytes(a)) {
                        face(&f.family, file.weight, file.italic, bytes);
                    }
                }
            }
            FontSource::Web => {}
        }
    }
}

pub(super) fn font_stack(f: &FontRef) -> String {
    std::iter::once(&f.family)
        .chain(f.fallback.iter())
        .map(|n| css_font_name(n))
        .collect::<Vec<_>>()
        .join(",")
}

/// 폰트 이름을 CSS 에 안전하게. 제네릭 패밀리는 그대로, 나머지는 따옴표.
pub(super) fn css_font_name(name: &str) -> String {
    const GENERIC: [&str; 6] = ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"];
    if GENERIC.contains(&name) || crate::tokens::var_name(name).is_some() {
        return name.to_string();
    }
    let clean: String = name
        .chars()
        .filter(|c| !matches!(c, '"' | '\'' | '\\' | ';' | '<' | '>' | '{' | '}'))
        .collect();
    format!("'{clean}'")
}

/// 색 문자열 화이트리스트. 허용되지 않는 문자가 있으면 `transparent`.
pub(crate) fn color(c: &str) -> String {
    let ok = !c.is_empty()
        && c.len() <= 64
        && c.chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '#' | '(' | ')' | ',' | '.' | '%' | ' ' | '-' | '/'));
    if ok { c.to_string() } else { "transparent".into() }
}

pub(super) fn safe_link(l: &str) -> bool {
    let lower = l.trim().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")
}

/// 소수점 2자리, 불필요한 0 제거.
pub(crate) fn num(v: f32) -> String {
    if !v.is_finite() {
        return "0".into();
    }
    let s = format!("{:.2}", v);
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.to_string() }
}

pub(super) fn transition_name(k: TransitionKind) -> &'static str {
    match k {
        TransitionKind::None => "none",
        TransitionKind::Fade => "fade",
        TransitionKind::Slide => "slide",
        TransitionKind::Zoom => "zoom",
        TransitionKind::Wipe => "wipe",
        TransitionKind::Cover => "cover",
        TransitionKind::Reveal => "reveal",
        TransitionKind::Flip => "flip",
        TransitionKind::Blur => "blur",
        TransitionKind::Morph => "morph",
        TransitionKind::Cube => "cube",
        TransitionKind::Flip3d => "flip3d",
        TransitionKind::Tilt => "tilt",
        TransitionKind::Split => "split",
        TransitionKind::Flash => "flash",
        TransitionKind::RandomBars => "random-bars",
        TransitionKind::Shape => "shape",
        TransitionKind::Doors => "doors",
        TransitionKind::Gallery => "gallery",
        TransitionKind::Pan => "pan",
        TransitionKind::Ferris => "ferris",
        TransitionKind::Conveyor => "conveyor",
        TransitionKind::Rotate => "rotate",
        TransitionKind::Window => "window",
        TransitionKind::Orbit => "orbit",
        TransitionKind::FlyThrough => "fly-through",
    }
}

pub(super) fn direction_name(d: TransitionDirection) -> &'static str {
    match d {
        TransitionDirection::FromRight => "from-right",
        TransitionDirection::FromLeft => "from-left",
        TransitionDirection::FromBottom => "from-bottom",
        TransitionDirection::FromTop => "from-top",
    }
}

pub(super) fn sound_name(s: TransitionSound) -> &'static str {
    match s {
        TransitionSound::None => "none",
        TransitionSound::Chime => "chime",
        TransitionSound::Click => "click",
        TransitionSound::Whoosh => "whoosh",
        TransitionSound::Pop => "pop",
        TransitionSound::Bell => "bell",
    }
}

pub(super) fn anim_name(p: AnimPreset) -> &'static str {
    match p {
        AnimPreset::FadeIn => "fade-in",
        AnimPreset::SlideInLeft => "slide-in-left",
        AnimPreset::SlideInRight => "slide-in-right",
        AnimPreset::SlideInUp => "slide-in-up",
        AnimPreset::SlideInDown => "slide-in-down",
        AnimPreset::ZoomIn => "zoom-in",
        AnimPreset::BlurIn => "blur-in",
        AnimPreset::Typewriter => "typewriter",
        AnimPreset::FadeOut => "fade-out",
        AnimPreset::SlideOutLeft => "slide-out-left",
        AnimPreset::SlideOutRight => "slide-out-right",
        AnimPreset::SlideOutUp => "slide-out-up",
        AnimPreset::SlideOutDown => "slide-out-down",
        AnimPreset::ZoomOut => "zoom-out",
        AnimPreset::BlurOut => "blur-out",
        AnimPreset::Pulse => "pulse",
        AnimPreset::Shake => "shake",
        AnimPreset::Glow => "glow",
        AnimPreset::Spin => "spin",
        AnimPreset::Grow => "grow",
        AnimPreset::FillColor => "fill-color",
        AnimPreset::FontColor => "font-color",
        AnimPreset::Transparency => "transparency",
        AnimPreset::Underline => "underline",
        AnimPreset::Wave => "wave",
        AnimPreset::LineColor => "line-color",
        AnimPreset::ObjectColor => "object-color",
        AnimPreset::ComplementaryColor => "complementary-color",
        AnimPreset::BrushColor => "brush-color",
        AnimPreset::BoldReveal => "bold-reveal",
        AnimPreset::MoveTo => "move-to",
        AnimPreset::Appear => "appear",
        AnimPreset::WipeInLeft => "wipe-in-left",
        AnimPreset::WipeInRight => "wipe-in-right",
        AnimPreset::WipeInUp => "wipe-in-up",
        AnimPreset::WipeInDown => "wipe-in-down",
        AnimPreset::SplitIn => "split-in",
        AnimPreset::WheelIn => "wheel-in",
        AnimPreset::GrowTurnIn => "grow-turn-in",
        AnimPreset::SwivelIn => "swivel-in",
        AnimPreset::BounceIn => "bounce-in",
        AnimPreset::FloatIn => "float-in",
        AnimPreset::RiseUp => "rise-up",
        AnimPreset::Disappear => "disappear",
        AnimPreset::WipeOutLeft => "wipe-out-left",
        AnimPreset::WipeOutRight => "wipe-out-right",
        AnimPreset::WipeOutUp => "wipe-out-up",
        AnimPreset::WipeOutDown => "wipe-out-down",
        AnimPreset::SplitOut => "split-out",
        AnimPreset::WheelOut => "wheel-out",
        AnimPreset::ShrinkTurnOut => "shrink-turn-out",
        AnimPreset::SwivelOut => "swivel-out",
        AnimPreset::BounceOut => "bounce-out",
        AnimPreset::FloatOut => "float-out",
        AnimPreset::SinkDown => "sink-down",
        AnimPreset::Teeter => "teeter",
        AnimPreset::ColorPulse => "color-pulse",
        AnimPreset::BoldFlash => "bold-flash",
        AnimPreset::Darken => "darken",
        AnimPreset::Lighten => "lighten",
        AnimPreset::Desaturate => "desaturate",
        AnimPreset::GrowShrink => "grow-shrink",
    }
}

pub(super) fn trigger_name(t: AnimTrigger) -> &'static str {
    match t {
        AnimTrigger::OnClick => "on-click",
        AnimTrigger::WithPrevious => "with-previous",
        AnimTrigger::AfterPrevious => "after-previous",
    }
}

pub(super) fn easing_css(e: Easing) -> &'static str {
    match e {
        Easing::Linear => "linear",
        Easing::Ease => "ease",
        Easing::EaseIn => "ease-in",
        Easing::EaseOut => "ease-out",
        Easing::EaseInOut => "ease-in-out",
    }
}

pub(super) fn align_css(a: TextAlign) -> &'static str {
    match a {
        TextAlign::Left => "left",
        TextAlign::Center => "center",
        TextAlign::Right => "right",
        TextAlign::Justify => "justify",
    }
}

pub(crate) fn esc_text(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            _ => o.push(c),
        }
    }
    o
}

pub(crate) fn esc_attr(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&#39;"),
            _ => o.push(c),
        }
    }
    o
}
