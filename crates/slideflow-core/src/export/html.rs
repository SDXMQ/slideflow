//! 단일 HTML 내보내기. 마크업은 DESIGN §2.2 DOM 계약을 따른다.
//!
//! - [`render_deck`]: 완전한 HTML 문서 (런타임 JS/CSS, 소스 JSON 내장).
//! - [`render_slide_fragment`]: 슬라이드 하나의 `<section>` 마크업. 에디터 캔버스가
//!   내보내기와 같은 마크업으로 그리기 위해 사용한다.

use std::collections::BTreeSet;
use std::fmt::Write as _;

use base64::Engine as _;

use crate::assets::AssetStore;
use crate::model::*;

pub const RUNTIME_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/slideflow-runtime.js"));
pub const RUNTIME_CSS: &str = include_str!(concat!(env!("OUT_DIR"), "/slideflow-runtime.css"));

/// 소스 JSON 을 담는 `<script>` 의 id.
pub const SOURCE_SCRIPT_ID: &str = "slideflow-source";

/// 에셋을 마크업에서 참조할 URL 로 바꾼다.
pub trait AssetResolver {
    fn url(&self, asset: &Asset) -> Option<String>;
}

/// 에셋 바이트를 data URI 로 인라인 (단일 HTML 내보내기용).
pub struct DataUriResolver<'a>(pub &'a dyn AssetStore);

impl AssetResolver for DataUriResolver<'_> {
    fn url(&self, asset: &Asset) -> Option<String> {
        let bytes = self.0.get(&asset.path)?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Some(format!("data:{};base64,{b64}", asset.mime))
    }
}

/// 에셋 URL 을 만들지 않음 (이미지 자리만 그림).
pub struct NoAssets;

impl AssetResolver for NoAssets {
    fn url(&self, _: &Asset) -> Option<String> {
        None
    }
}

#[derive(Debug, Clone)]
pub struct ExportOptions {
    /// 소스 JSON 내장 여부 (HTML 왕복 편집용, 기본 true).
    pub embed_source: bool,
    /// 런타임 JS 포함 여부 (false 면 정적 첫 화면만).
    pub include_runtime: bool,
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self {
            embed_source: true,
            include_runtime: true,
        }
    }
}

/// 완전한 단일 HTML 문서를 생성한다.
pub fn render_deck(doc: &Presentation, assets: &dyn AssetResolver, opts: &ExportOptions) -> String {
    let mut out = String::with_capacity(16 * 1024);
    out.push_str("<!DOCTYPE html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"utf-8\">\n");
    out.push_str("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n");
    let _ = writeln!(out, "<meta name=\"generator\" content=\"SlideFlow {}\">", env!("CARGO_PKG_VERSION"));
    let _ = writeln!(out, "<title>{}</title>", esc_text(&doc.meta.title));
    for url in font_css_urls(doc) {
        let _ = writeln!(out, "<link rel=\"stylesheet\" href=\"{}\">", esc_attr(&url));
    }
    out.push_str("<style>\n");
    out.push_str(RUNTIME_CSS);
    let _ = writeln!(
        out,
        "\n.sf-deck{{--sf-font-heading:{};--sf-font-body:{};font-family:var(--sf-font-body)}}",
        font_stack(&doc.theme.fonts.heading),
        font_stack(&doc.theme.fonts.body)
    );
    out.push_str("</style>\n</head>\n<body>\n");
    out.push_str(&render_deck_markup(doc, assets));
    if opts.embed_source {
        let _ = writeln!(
            out,
            "<script id=\"{SOURCE_SCRIPT_ID}\" type=\"application/json\">{}</script>",
            source_json(doc)
        );
    }
    if opts.include_runtime {
        out.push_str("<script>\n");
        // `</script` 가 런타임 안에 있으면 깨지므로 방어.
        out.push_str(&RUNTIME_JS.replace("</script", "<\\/script"));
        out.push_str("\n</script>\n");
    }
    out.push_str("</body>\n</html>\n");
    out
}

/// `<div class="sf-deck">…</div>` 덱 마크업 (런타임·소스 JSON 없음).
/// 내보내기와 에디터 슬라이드 쇼(런타임을 번들로 실행)가 같이 쓴다.
pub fn render_deck_markup(doc: &Presentation, assets: &dyn AssetResolver) -> String {
    let mut out = String::with_capacity(8 * 1024);
    let Size { width, height } = doc.meta.size;
    let _ = write!(out, "<div class=\"sf-deck\" data-width=\"{width}\" data-height=\"{height}\"");
    if doc.show.loop_until_esc {
        out.push_str(" data-loop=\"true\"");
    }
    out.push_str(">\n");
    for slide in &doc.slides {
        render_slide(&mut out, doc, slide, assets);
    }
    out.push_str("</div>\n");
    out
}

/// 테마 웹폰트 CSS URL (https 만). 에디터가 `<link>` 로 불러올 때도 쓴다.
pub fn theme_font_urls(doc: &Presentation) -> Vec<String> {
    font_css_urls(doc).into_iter().collect()
}

/// 슬라이드 하나의 `<section class="sf-slide">` 마크업.
pub fn render_slide_fragment(doc: &Presentation, slide_id: &str, assets: &dyn AssetResolver) -> Option<String> {
    let slide = doc.slide(slide_id)?;
    let mut out = String::new();
    render_slide(&mut out, doc, slide, assets);
    Some(out)
}

/// 내장용 소스 JSON. `<` 를 이스케이프해 `</script>` 조기 종료를 막는다
/// (JSON 에서 `<` 는 문자열 안에만 나오므로 `<` 치환이 안전).
pub fn source_json(doc: &Presentation) -> String {
    serde_json::to_string(doc)
        .expect("Presentation 직렬화는 실패하지 않음")
        .replace('<', "\\u003c")
}

fn render_slide(out: &mut String, doc: &Presentation, slide: &Slide, assets: &dyn AssetResolver) {
    let bg = slide.background.as_ref().unwrap_or(&doc.theme.background);
    let t = &slide.transition;
    let _ = write!(
        out,
        "<section class=\"sf-slide\" data-slide-id=\"{}\" data-transition=\"{}\" data-transition-duration=\"{}\" data-transition-easing=\"{}\"",
        esc_attr(&slide.id),
        transition_name(t.kind),
        t.duration_ms,
        easing_css(t.easing),
    );
    write_slide_extras(out, slide);
    let _ = write!(
        out,
        " style=\"{}{}\">",
        esc_attr(&background_css(bg)),
        esc_attr(&theme_css(&doc.theme))
    );
    out.push('\n');
    if let Background::Image { asset_id } = bg
        && let Some((asset, url)) = doc.asset(asset_id).and_then(|a| assets.url(a).map(|u| (a, u)))
    {
        let _ = writeln!(
            out,
            "<img class=\"sf-bg\" alt=\"\" data-asset-id=\"{}\" src=\"{}\" style=\"position:absolute;inset:0;width:100%;height:100%;object-fit:cover\">",
            esc_attr(&asset.id),
            esc_attr(&url)
        );
    }
    let seq = anim_sequence(slide);
    for (ei, el) in slide.elements.iter().enumerate() {
        render_element(out, doc, el, assets, &seq[ei]);
    }
    if !slide.notes.is_empty() {
        let _ = writeln!(out, "<aside class=\"sf-notes\" hidden>{}</aside>", esc_text(&slide.notes));
    }
    out.push_str("</section>\n");
}

/// 전환·숨기기 속성. 기본값이면 생략해 기존 마크업과 같게 둔다.
fn write_slide_extras(out: &mut String, slide: &Slide) {
    let t = &slide.transition;
    if t.direction != TransitionDirection::default() {
        let _ = write!(out, " data-transition-direction=\"{}\"", direction_name(t.direction));
    }
    if t.sound != TransitionSound::None {
        let _ = write!(out, " data-transition-sound=\"{}\"", sound_name(t.sound));
    }
    if !t.advance_on_click {
        out.push_str(" data-advance-click=\"false\"");
    }
    if let Some(ms) = t.advance_after_ms {
        let _ = write!(out, " data-advance-after=\"{ms}\"");
    }
    if slide.hidden {
        out.push_str(" data-hidden=\"true\"");
    }
}

/// 테마 글꼴 변수·기본 글자색. 섹션에 두어 캔버스 조각과 내보낸 덱이 같게 보인다.
fn theme_css(theme: &Theme) -> String {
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

/// 요소별 애니메이션의 슬라이드 안 재생 순번. `결과[요소 인덱스][애니메이션 인덱스]` = 순번.
/// 정렬 키: (`Animation::order`, 요소 z 순서, 요소 안 인덱스).
pub fn anim_sequence(slide: &Slide) -> Vec<Vec<u32>> {
    let mut keys: Vec<(u32, usize, usize)> = slide
        .elements
        .iter()
        .enumerate()
        .flat_map(|(ei, el)| el.animations.iter().enumerate().map(move |(ai, a)| (a.order, ei, ai)))
        .collect();
    keys.sort();
    let mut seq: Vec<Vec<u32>> = slide.elements.iter().map(|el| vec![0; el.animations.len()]).collect();
    for (n, (_, ei, ai)) in keys.into_iter().enumerate() {
        seq[ei][ai] = n as u32;
    }
    seq
}

fn render_element(out: &mut String, doc: &Presentation, el: &Element, assets: &dyn AssetResolver, seq: &[u32]) {
    let kind_class = match &el.content {
        Content::Text(_) => "sf-text",
        Content::Shape { .. } => "sf-shape",
        Content::Image { .. } => "sf-image",
    };
    let mut classes = vec!["sf-el", kind_class];
    let mut css = frame_css(&el.frame);
    style_css(&mut css, &el.style, &el.content);
    for fx in &el.effects {
        match fx {
            Effect::Glass { tint, blur } => {
                classes.push("sf-fx-glass");
                let _ = write!(css, "--sf-glass-tint:{};--sf-glass-blur:{}px;", color(tint), num(*blur));
            }
            Effect::Neon { color: c, size } => {
                classes.push("sf-fx-neon");
                let _ = write!(css, "--sf-neon-color:{};--sf-neon-size:{}px;", color(c), num(*size));
            }
            Effect::GradientText { angle, stops } => {
                classes.push("sf-fx-gradient-text");
                let _ = write!(css, "--sf-gradient:{};", linear_gradient(*angle, stops));
            }
        }
    }
    let _ = write!(
        out,
        "<div class=\"{}\" data-el-id=\"{}\" style=\"{}\"",
        classes.join(" "),
        esc_attr(&el.id),
        esc_attr(&css)
    );
    // data-anim* 단일 속성 = 요소에서 가장 먼저 재생되는 애니메이션 (하위 호환).
    // 2개 이상이면 data-anims 에 전체 목록(JSON)을 더 넣고, 런타임은 그쪽을 우선한다.
    if let Some((ai, a)) = el.animations.iter().enumerate().min_by_key(|(i, _)| seq[*i]) {
        let _ = write!(
            out,
            " data-anim=\"{}\" data-anim-trigger=\"{}\" data-anim-delay=\"{}\" data-anim-duration=\"{}\" data-anim-easing=\"{}\" data-anim-order=\"{}\"",
            anim_name(a.preset),
            trigger_name(a.trigger),
            a.delay_ms,
            a.duration_ms,
            easing_css(a.easing),
            seq[ai]
        );
    }
    if el.animations.len() > 1 {
        let list: Vec<String> = el
            .animations
            .iter()
            .zip(seq)
            .map(|(a, n)| {
                format!(
                    "{{\"preset\":\"{}\",\"trigger\":\"{}\",\"delay\":{},\"duration\":{},\"easing\":\"{}\",\"order\":{}}}",
                    anim_name(a.preset),
                    trigger_name(a.trigger),
                    a.delay_ms,
                    a.duration_ms,
                    easing_css(a.easing),
                    n
                )
            })
            .collect();
        let _ = write!(out, " data-anims=\"{}\"", esc_attr(&format!("[{}]", list.join(","))));
    }
    out.push('>');
    match &el.content {
        Content::Text(t) => render_text(out, t),
        Content::Shape { .. } => {}
        Content::Image { asset_id, alt } => {
            if let Some((asset, url)) = doc.asset(asset_id).and_then(|a| assets.url(a).map(|u| (a, u))) {
                let _ = write!(
                    out,
                    "<img alt=\"{}\" data-asset-id=\"{}\" src=\"{}\" style=\"width:100%;height:100%;object-fit:cover;border-radius:inherit\">",
                    esc_attr(alt),
                    esc_attr(&asset.id),
                    esc_attr(&url)
                );
            }
        }
    }
    out.push_str("</div>\n");
}

fn render_text(out: &mut String, t: &TextContent) {
    let justify = match t.vertical_align {
        VerticalAlign::Top => "flex-start",
        VerticalAlign::Middle => "center",
        VerticalAlign::Bottom => "flex-end",
    };
    let _ = write!(
        out,
        "<div class=\"sf-text-body\" style=\"display:flex;flex-direction:column;justify-content:{justify};width:100%;height:100%\">"
    );
    let mut open_list: Option<ListKind> = None;
    for p in &t.paragraphs {
        if open_list != p.list {
            close_list(out, open_list);
            match p.list {
                Some(ListKind::Bullet) => out.push_str("<ul>"),
                Some(ListKind::Ordered) => out.push_str("<ol>"),
                None => {}
            }
            open_list = p.list;
        }
        let tag = if p.list.is_some() { "li" } else { "p" };
        let _ = write!(out, "<{tag} style=\"text-align:{}\">", align_css(p.align));
        if p.runs.iter().all(|r| r.text.is_empty()) {
            out.push_str("<br>");
        }
        for r in &p.runs {
            render_run(out, r);
        }
        let _ = write!(out, "</{tag}>");
    }
    close_list(out, open_list);
    out.push_str("</div>");
}

fn close_list(out: &mut String, list: Option<ListKind>) {
    match list {
        Some(ListKind::Bullet) => out.push_str("</ul>"),
        Some(ListKind::Ordered) => out.push_str("</ol>"),
        None => {}
    }
}

fn render_run(out: &mut String, r: &Run) {
    if r.text.is_empty() {
        return;
    }
    let mut css = String::new();
    if r.bold {
        css.push_str("font-weight:700;");
    }
    if r.italic {
        css.push_str("font-style:italic;");
    }
    if r.underline {
        css.push_str("text-decoration:underline;");
    }
    if let Some(c) = &r.color {
        let _ = write!(css, "color:{};", color(c));
    }
    if let Some(s) = r.size {
        let _ = write!(css, "font-size:{}px;", num(s));
    }
    if let Some(f) = &r.font {
        let _ = write!(css, "font-family:{};", css_font_name(f));
    }
    let text = esc_text(&r.text).replace('\n', "<br>");
    let inner = if css.is_empty() {
        text
    } else {
        format!("<span style=\"{}\">{text}</span>", esc_attr(&css))
    };
    match r.link.as_deref().filter(|l| safe_link(l)) {
        Some(href) => {
            let _ = write!(out, "<a href=\"{}\" target=\"_blank\" rel=\"noopener\">{inner}</a>", esc_attr(href));
        }
        None => out.push_str(&inner),
    }
}

fn frame_css(f: &Frame) -> String {
    let mut s = format!("left:{}px;top:{}px;width:{}px;height:{}px;", num(f.x), num(f.y), num(f.w), num(f.h));
    if f.rotation != 0.0 {
        let _ = write!(s, "transform:rotate({}deg);", num(f.rotation));
    }
    s
}

fn style_css(css: &mut String, st: &Style, content: &Content) {
    match &st.fill {
        Fill::None => {}
        Fill::Solid { color: c } => {
            let _ = write!(css, "background:{};", color(c));
        }
        Fill::LinearGradient { angle, stops } => {
            let _ = write!(css, "background:{};", linear_gradient(*angle, stops));
        }
    }
    if let Some(b) = &st.border {
        let style = match b.style {
            BorderStyle::Solid => "solid",
            BorderStyle::Dashed => "dashed",
            BorderStyle::Dotted => "dotted",
        };
        let _ = write!(css, "border:{}px {style} {};", num(b.width), color(&b.color));
    }
    if matches!(content, Content::Shape { shape: ShapeKind::Ellipse }) {
        css.push_str("border-radius:50%;");
    } else if st.radius > 0.0 {
        let _ = write!(css, "border-radius:{}px;", num(st.radius));
    }
    if let Some(sh) = &st.shadow {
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
    if st.opacity < 1.0 {
        let _ = write!(css, "opacity:{};", num(st.opacity.clamp(0.0, 1.0)));
    }
    if st.blur > 0.0 {
        let _ = write!(css, "filter:blur({}px);", num(st.blur));
    }
    if st.backdrop_blur > 0.0 {
        let _ = write!(
            css,
            "backdrop-filter:blur({0}px);-webkit-backdrop-filter:blur({0}px);",
            num(st.backdrop_blur)
        );
    }
}

fn background_css(bg: &Background) -> String {
    match bg {
        Background::Solid { color: c } => format!("background:{};", color(c)),
        Background::LinearGradient { angle, stops } => format!("background:{};", linear_gradient(*angle, stops)),
        Background::Image { .. } => "background:#000;".into(),
    }
}

fn linear_gradient(angle: f32, stops: &[GradientStop]) -> String {
    let mut s = format!("linear-gradient({}deg", num(angle));
    for st in stops {
        let _ = write!(s, ",{} {}%", color(&st.color), num(st.offset.clamp(0.0, 1.0) * 100.0));
    }
    s.push(')');
    s
}

fn font_css_urls(doc: &Presentation) -> BTreeSet<String> {
    [&doc.theme.fonts.heading, &doc.theme.fonts.body]
        .into_iter()
        .filter_map(|f| f.css_url.clone())
        .filter(|u| u.starts_with("https://"))
        .collect()
}

fn font_stack(f: &FontRef) -> String {
    std::iter::once(&f.family)
        .chain(f.fallback.iter())
        .map(|n| css_font_name(n))
        .collect::<Vec<_>>()
        .join(",")
}

/// 폰트 이름을 CSS 에 안전하게. 제네릭 패밀리는 그대로, 나머지는 따옴표.
fn css_font_name(name: &str) -> String {
    const GENERIC: [&str; 6] = ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"];
    if GENERIC.contains(&name) {
        return name.to_string();
    }
    let clean: String = name
        .chars()
        .filter(|c| !matches!(c, '"' | '\'' | '\\' | ';' | '<' | '>' | '{' | '}'))
        .collect();
    format!("'{clean}'")
}

/// 색 문자열 화이트리스트. 허용되지 않는 문자가 있으면 `transparent`.
fn color(c: &str) -> String {
    let ok = !c.is_empty()
        && c.len() <= 64
        && c.chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '#' | '(' | ')' | ',' | '.' | '%' | ' ' | '-' | '/'));
    if ok { c.to_string() } else { "transparent".into() }
}

fn safe_link(l: &str) -> bool {
    let lower = l.trim().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")
}

/// 소수점 2자리, 불필요한 0 제거.
fn num(v: f32) -> String {
    if !v.is_finite() {
        return "0".into();
    }
    let s = format!("{:.2}", v);
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.to_string() }
}

fn transition_name(k: TransitionKind) -> &'static str {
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
    }
}

fn direction_name(d: TransitionDirection) -> &'static str {
    match d {
        TransitionDirection::FromRight => "from-right",
        TransitionDirection::FromLeft => "from-left",
        TransitionDirection::FromBottom => "from-bottom",
        TransitionDirection::FromTop => "from-top",
    }
}

fn sound_name(s: TransitionSound) -> &'static str {
    match s {
        TransitionSound::None => "none",
        TransitionSound::Chime => "chime",
        TransitionSound::Click => "click",
        TransitionSound::Whoosh => "whoosh",
        TransitionSound::Pop => "pop",
        TransitionSound::Bell => "bell",
    }
}

fn anim_name(p: AnimPreset) -> &'static str {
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
    }
}

fn trigger_name(t: AnimTrigger) -> &'static str {
    match t {
        AnimTrigger::OnClick => "on-click",
        AnimTrigger::WithPrevious => "with-previous",
        AnimTrigger::AfterPrevious => "after-previous",
    }
}

fn easing_css(e: Easing) -> &'static str {
    match e {
        Easing::Linear => "linear",
        Easing::Ease => "ease",
        Easing::EaseIn => "ease-in",
        Easing::EaseOut => "ease-out",
        Easing::EaseInOut => "ease-in-out",
    }
}

fn align_css(a: TextAlign) -> &'static str {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn num_formats() {
        assert_eq!(num(1.0), "1");
        assert_eq!(num(1.5), "1.5");
        assert_eq!(num(1.256), "1.26");
        assert_eq!(num(-0.001), "0");
        assert_eq!(num(f32::NAN), "0");
    }

    #[test]
    fn color_whitelist() {
        assert_eq!(color("#fff"), "#fff");
        assert_eq!(color("rgb(1, 2, 3)"), "rgb(1, 2, 3)");
        assert_eq!(color("red;} body{display:none"), "transparent");
        assert_eq!(color("url(javascript:x)"), "transparent");
    }

    #[test]
    fn links_are_filtered() {
        assert!(safe_link("https://a.b"));
        assert!(!safe_link("javascript:alert(1)"));
    }
}
