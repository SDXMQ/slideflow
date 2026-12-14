//! 단일 HTML 내보내기. 마크업은 DESIGN §2.2 DOM 계약을 따른다.
//!
//! - [`render_deck`]: 완전한 HTML 문서 (런타임 JS/CSS, 소스 JSON 내장).
//! - [`render_slide_fragment`]: 슬라이드 하나의 `<section>` 마크업. 에디터 캔버스가
//!   내보내기와 같은 마크업으로 그리기 위해 사용한다.

use std::fmt::Write as _;

use base64::Engine as _;

use crate::assets::AssetStore;
use crate::export::{effects, objects};
use crate::model::*;

pub const RUNTIME_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/slideflow-runtime.js"));
pub const RUNTIME_CSS: &str = include_str!(concat!(env!("OUT_DIR"), "/slideflow-runtime.css"));
/// 발표 중 도구 (runtime/slideflow-tools.{js,css}, MIT). 런타임보다 먼저 실어야 덱에 붙는다.
pub const TOOLS_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/slideflow-tools.js"));
pub const TOOLS_CSS: &str = include_str!(concat!(env!("OUT_DIR"), "/slideflow-tools.css"));

/// 소스 JSON 을 담는 `<script>` 의 id.
pub const SOURCE_SCRIPT_ID: &str = "slideflow-source";

/// 에셋을 마크업에서 참조할 URL 로 바꾼다.
pub trait AssetResolver {
    fn url(&self, asset: &Asset) -> Option<String>;
    /// 원본 바이트 (가져온 글꼴을 서브셋으로 넣을 때). 바이트가 없는 해석기는 None.
    fn bytes(&self, _asset: &Asset) -> Option<&[u8]> {
        None
    }
}

/// 에셋 바이트를 data URI 로 인라인 (단일 HTML 내보내기용).
pub struct DataUriResolver<'a>(pub &'a dyn AssetStore);

impl AssetResolver for DataUriResolver<'_> {
    fn url(&self, asset: &Asset) -> Option<String> {
        let bytes = self.0.get(&asset.path)?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Some(format!("data:{};base64,{b64}", asset.mime))
    }
    fn bytes(&self, asset: &Asset) -> Option<&[u8]> {
        self.0.get(&asset.path)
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
    /// 슬라이드 메모를 HTML 주석으로 남길지 (기본 true). false 면 주석도,
    /// 내장 소스 JSON 의 메모도 모두 뺀다.
    pub include_memos: bool,
    /// 문서가 쓰는 PC 글꼴(`FontSource::System`)의 파일. 앱이 이 PC 에서 찾아 넘긴다.
    /// 여기 없는 PC 글꼴은 넣지 않는다 (보는 PC 에 있으면 그 글꼴, 없으면 대체 글꼴).
    pub system_fonts: Vec<SystemFontFile>,
}

/// 내보낼 때 넣을 PC 글꼴 파일 하나.
#[derive(Debug, Clone)]
pub struct SystemFontFile {
    pub family: String,
    pub weight: u16,
    pub italic: bool,
    pub bytes: Vec<u8>,
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self {
            embed_source: true,
            include_runtime: true,
            system_fonts: vec![],
            include_memos: true,
        }
    }
}

/// 완전한 단일 HTML 문서를 생성한다.
pub fn render_deck(doc: &Presentation, assets: &dyn AssetResolver, opts: &ExportOptions) -> String {
    let stripped;
    let doc = if opts.include_memos {
        doc
    } else {
        stripped = without_memos(doc);
        &stripped
    };
    let mut out = String::with_capacity(16 * 1024);
    push_head_meta(&mut out, doc);
    out.push_str("<style>\n");
    out.push_str(RUNTIME_CSS);
    if opts.include_runtime && doc.show.tools {
        out.push_str(TOOLS_CSS);
    }
    effects::push_css(&mut out, doc);
    out.push('\n');
    out.push_str(&deck_css(doc, assets, &opts.system_fonts));
    if !doc.stylesheet.trim().is_empty() {
        out.push_str("/* 문서 스타일시트 */\n");
        out.push_str(&escape_style_close(&doc.stylesheet));
        out.push('\n');
    }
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
        if doc.show.tools && !TOOLS_JS.is_empty() {
            out.push_str("<script>\n");
            out.push_str(&TOOLS_JS.replace("</script", "<\\/script"));
            out.push_str("\n</script>\n");
        }
        out.push_str("<script>\n");
        // `</script` 가 런타임 안에 있으면 깨지므로 방어.
        out.push_str(&RUNTIME_JS.replace("</script", "<\\/script"));
        out.push_str("\n</script>\n");
        effects::push_js(&mut out, doc);
        // 사용자 스크립트는 런타임 다음 (SlideFlow.on 을 쓸 수 있게)
        if !doc.script.trim().is_empty() {
            out.push_str("<script>\n");
            out.push_str(&escape_script_close(&doc.script));
            out.push_str("\n</script>\n");
        }
    }
    out.push_str("</body>\n</html>\n");
    out
}

mod css;
mod elements;
mod text;

#[allow(unused_imports)]
pub(crate) use css::*;
#[allow(unused_imports)]
pub(crate) use elements::*;
pub use elements::{anim_sequence, comment_safe, ink_path, zoom_section_end};
pub use text::number_style_css;

/// `<head>` 공통 부분: charset, viewport, generator, 제목, 웹폰트 링크.
pub(crate) fn push_head_meta(out: &mut String, doc: &Presentation) {
    let lang = doc.meta.lang.as_deref().filter(|l| is_valid_lang(l)).unwrap_or("ko");
    let _ = writeln!(
        out,
        "<!DOCTYPE html>\n<html lang=\"{}\">\n<head>\n<meta charset=\"utf-8\">",
        esc_attr(lang)
    );
    out.push_str("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n");
    let _ = writeln!(out, "<meta name=\"generator\" content=\"SlideFlow {}\">", env!("CARGO_PKG_VERSION"));
    if let Some(author) = doc.meta.author.as_deref().filter(|s| !s.is_empty()) {
        let _ = writeln!(out, "<meta name=\"author\" content=\"{}\">", esc_attr(author));
    }
    if let Some(subject) = doc.meta.subject.as_deref().filter(|s| !s.is_empty()) {
        let _ = writeln!(out, "<meta name=\"description\" content=\"{}\">", esc_attr(subject));
    }
    if !doc.meta.keywords.is_empty() {
        let joined = doc.meta.keywords.join(", ");
        let _ = writeln!(out, "<meta name=\"keywords\" content=\"{}\">", esc_attr(&joined));
    }
    let _ = writeln!(out, "<title>{}</title>", esc_text(&doc.meta.title));
    for url in font_css_urls(doc) {
        let _ = writeln!(out, "<link rel=\"stylesheet\" href=\"{}\">", esc_attr(&url));
    }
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
    if doc.show.fit == StageFit::Fill {
        out.push_str(" data-fit=\"fill\"");
    }
    if !doc.show.tools {
        out.push_str(" data-tools=\"false\"");
    }
    match doc.show.kind {
        ShowKind::Speaker => {}
        ShowKind::Window => out.push_str(" data-show-kind=\"window\""),
        ShowKind::Kiosk => out.push_str(" data-show-kind=\"kiosk\""),
    }
    if doc.show.without_animation {
        out.push_str(" data-no-anim=\"true\"");
    }
    if doc.show.without_narration {
        out.push_str(" data-no-narration=\"true\"");
    }
    if !doc.show.use_timings {
        out.push_str(" data-auto-advance=\"false\"");
    }
    if !doc.show.show_media_controls {
        out.push_str(" data-media-controls=\"false\"");
    }
    let slide_order: Option<Vec<&str>> = if let Some(cid) = doc.show.active_custom_show.as_deref() {
        doc.show.custom_shows.iter().find(|cs| cs.id == cid).map(|cs| {
            cs.slide_ids
                .iter()
                .filter(|id| doc.slides.iter().any(|s| s.id == **id))
                .map(String::as_str)
                .collect()
        })
    } else if doc.show.slide_from.is_some() || doc.show.slide_to.is_some() {
        let total = doc.slides.len();
        if total > 0 {
            let from = doc.show.slide_from.unwrap_or(1).max(1) as usize;
            let to = doc.show.slide_to.unwrap_or(total as u32).max(1) as usize;
            if from <= to && from <= total {
                Some(doc.slides[(from - 1)..to.min(total)].iter().map(|s| s.id.as_str()).collect())
            } else {
                Some(Vec::new())
            }
        } else {
            None
        }
    } else {
        None
    };
    if let Some(ids) = slide_order.filter(|v| !v.is_empty()) {
        let _ = write!(out, " data-slide-order=\"{}\"", esc_attr(&ids.join(",")));
    }
    if let Some(bps) = crate::responsive::data_attr(doc) {
        let _ = write!(out, " data-breakpoints=\"{}\"", esc_attr(&bps));
    }
    for (attr, c) in [("data-pen-color", &doc.show.pen_color), ("data-laser-color", &doc.show.laser_color)] {
        if let Some(c) = c.as_deref().map(color).filter(|c| c != "transparent") {
            let _ = write!(out, " {attr}=\"{}\"", esc_attr(&c));
        }
    }
    let deck_label = if doc.meta.title.trim().is_empty() {
        "프레젠테이션"
    } else {
        doc.meta.title.trim()
    };
    let _ = writeln!(
        out,
        " role=\"region\" aria-roledescription=\"presentation\" aria-label=\"{}\">",
        esc_attr(deck_label)
    );
    for slide in &doc.slides {
        render_slide(&mut out, doc, slide, assets);
    }
    out.push_str("</div>\n");
    // 반응형 재정의: 화면 너비 조건 (런타임도 같은 조건으로 스테이지 크기를 바꾼다)
    let media = crate::responsive::media_css(doc);
    if !media.is_empty() {
        let _ = write!(out, "<style data-sf-responsive>\n{media}</style>\n");
    }
    // 상태 스타일 (마우스 올림·누름)
    let states = crate::states::css(doc);
    if !states.is_empty() {
        let _ = write!(out, "<style data-sf-states>\n{states}</style>\n");
    }
    objects::push_model_sources(&mut out, doc, assets);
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
    // 반응형 미리보기: 캔버스가 .sf-bp-태블릿 등을 붙이면 적용 (화면 너비와 무관)
    let bp = crate::responsive::scoped_css(doc, slide);
    if !bp.is_empty() {
        let _ = writeln!(out, "<style data-sf-responsive>{bp}</style>");
    }
    Some(out)
}

/// 내장용 소스 JSON. `<` 를 이스케이프해 `</script>` 조기 종료를 막는다
/// (JSON 에서 `<` 는 문자열 안에만 나오므로 `<` 치환이 안전).
pub fn source_json(doc: &Presentation) -> String {
    serde_json::to_string(doc)
        .expect("Presentation 직렬화는 실패하지 않음")
        .replace('<', "\\u003c")
}

/// 슬라이드 뒤에 깔리는 마스터·레이아웃 (배경 순서와 그릴 개체 순서).
/// 레이아웃 자신을 그릴 때(마스터 보기)는 마스터만 뒤에 깔린다.
fn backdrops<'a>(doc: &'a Presentation, slide: &Slide) -> Vec<&'a Slide> {
    let Some(master) = doc.master() else { return vec![] };
    if master.id == slide.id {
        return vec![];
    }
    if doc.is_layout(&slide.id) {
        return vec![master];
    }
    let layout = slide
        .layout
        .as_deref()
        .and_then(|id| doc.layouts.iter().skip(1).find(|l| l.id == id));
    match layout {
        Some(l) => vec![master, l],
        None => vec![master],
    }
}

/// 마스터·레이아웃에서 슬라이드 뒤에 그리는 개체 (개체 틀 제외, 애니메이션 없이).
fn render_backdrop_elements(out: &mut String, doc: &Presentation, slide: &Slide, layers: &[&Slide], assets: &dyn AssetResolver) {
    if slide.hide_master {
        return;
    }
    // 레이아웃이 배경 그래픽을 숨기면 마스터 개체는 빠진다
    let skip_master = layers.len() == 2 && layers[1].hide_master;
    for (i, layer) in layers.iter().enumerate() {
        if i == 0 && skip_master {
            continue;
        }
        for el in layer.elements.iter().filter(|e| e.placeholder.is_none()) {
            let el = Element {
                animations: vec![],
                ..el.clone()
            };
            // 배경 그래픽 표시: 동적 콘텐츠 전환이 배경과 함께 제자리에 둔다
            let mut one = String::new();
            render_element(&mut one, doc, &el, assets, &[]);
            out.push_str(&one.replacen("class=\"sf-el ", "class=\"sf-el sf-backdrop ", 1));
        }
    }
}

pub(super) fn render_slide(out: &mut String, doc: &Presentation, slide: &Slide, assets: &dyn AssetResolver) {
    let start = out.len();
    render_slide_body(out, doc, slide, assets);
    // SVG 속성은 CSS 변수를 못 읽으므로 디자인 토큰 값으로
    if !doc.tokens.is_empty() {
        let tail = out.split_off(start);
        out.push_str(&crate::tokens::resolve_svg_attrs(doc, &tail));
    }
}

fn slide_aria_label(doc: &Presentation, slide: &Slide) -> String {
    let title = slide
        .elements
        .iter()
        .find(|e| e.placeholder.as_ref().is_some_and(|p| p.kind == PlaceholderKind::Title))
        .and_then(|e| match &e.content {
            Content::Text(t) => {
                let s = t
                    .paragraphs
                    .iter()
                    .flat_map(|p| p.runs.iter().map(|r| r.text.as_str()))
                    .collect::<String>();
                let trimmed = s.split_whitespace().collect::<Vec<_>>().join(" ");
                if trimmed.is_empty() { None } else { Some(trimmed) }
            }
            _ => None,
        });
    match doc.slide_index(&slide.id) {
        Some(idx) => match title {
            Some(t) => format!("슬라이드 {}: {t}", idx + 1),
            None => format!("슬라이드 {}", idx + 1),
        },
        None => slide
            .name
            .as_deref()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or("슬라이드 레이아웃")
            .to_string(),
    }
}

pub(super) fn render_slide_body(out: &mut String, doc: &Presentation, slide: &Slide, assets: &dyn AssetResolver) {
    let layers = backdrops(doc, slide);
    let bg = slide
        .background
        .as_ref()
        .or_else(|| layers.iter().rev().find_map(|l| l.background.as_ref()))
        .unwrap_or(&doc.theme.background);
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
        " role=\"region\" aria-roledescription=\"slide\" aria-label=\"{}\"",
        esc_attr(&slide_aria_label(doc, slide))
    );
    let _ = write!(
        out,
        " style=\"{}{}{}\">",
        esc_attr(&background_css(bg)),
        esc_attr(&theme_css(&doc.theme)),
        esc_attr(&crate::tokens::slide_css(doc))
    );
    out.push('\n');
    render_memos(out, &slide.memos);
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
    effects::render_ambient(out, slide);
    render_backdrop_elements(out, doc, slide, &layers, assets);
    let seq = anim_sequence(slide);
    let tree = crate::layout::Tree::new(slide);
    let flow = Flow { tree: &tree, seq: &seq };
    for (ei, el) in slide.elements.iter().enumerate() {
        // 오토 레이아웃 자식은 부모 프레임 안에서 그린다
        if !tree.is_flow_child(ei) {
            render_element_in(out, doc, el, assets, &seq[ei], Some(&flow), None);
        }
    }
    render_footer(out, doc, slide);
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

#[cfg(test)]
mod tests {
    use super::css::safe_link;
    use super::text::render_text;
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

    // ---------- 삽입 탭 ----------

    fn doc_with(content: Content, style: Style) -> Presentation {
        let mut doc = Presentation::new("t");
        let sid = doc.slides[0].id.clone();
        doc.slide_mut(&sid).unwrap().elements.push(Element {
            lock_aspect: false,
            locked: false,
            web: Default::default(),
            id: "e1".into(),
            frame: Frame {
                x: 0.0,
                y: 0.0,
                w: 200.0,
                h: 100.0,
                rotation: 0.0,
            },
            style,
            effects: vec![],
            animations: vec![],
            content,
            interactions: vec![],
            start_hidden: false,
            anchor: None,
            placeholder: None,
            name: None,
            hidden: false,
        });
        doc
    }

    fn slide_html(doc: &Presentation) -> String {
        render_slide_fragment(doc, &doc.slides[0].id, &NoAssets).unwrap()
    }

    fn shape(kind: ShapeKind) -> Content {
        Content::Shape {
            shape: kind,
            adjust: vec![],
            flip_h: false,
            flip_v: false,
        }
    }

    #[test]
    fn polygon_shape_exports_svg_fill_and_outline() {
        let style = Style {
            fill: Fill::Solid { color: "#2563eb".into() },
            border: Some(Border {
                width: 3.0,
                color: "#000".into(),
                style: BorderStyle::Dashed,
            }),
            ..Style::default()
        };
        let html = slide_html(&doc_with(shape(ShapeKind::Star5), style));
        assert!(html.contains("class=\"sf-shape-svg\""));
        assert!(html.contains("fill=\"#2563eb\" stroke=\"#000\" stroke-width=\"3\" stroke-dasharray=\"9 9\""));
        // CSS 배경·테두리는 쓰지 않는다
        assert!(!html.contains("border:3px") && !html.contains("background:#2563eb"));
    }

    #[test]
    fn rect_and_ellipse_keep_css_drawing() {
        let style = Style {
            fill: Fill::Solid { color: "#ff0000".into() },
            ..Style::default()
        };
        let html = slide_html(&doc_with(shape(ShapeKind::Ellipse), style));
        assert!(html.contains("background:#ff0000") && html.contains("border-radius:50%"));
        assert!(!html.contains("sf-shape-svg"));
    }

    fn list_para(text: &str, kind: ListKind, level: u8) -> Paragraph {
        Paragraph {
            runs: vec![Run::plain(text)],
            list: Some(kind),
            level,
            ..Default::default()
        }
    }

    #[test]
    fn list_levels_nest_and_markers_render() {
        let mut deep = list_para("셋", ListKind::Bullet, 5);
        deep.marker = Some("■\"".into());
        let mut num = list_para("넷", ListKind::Ordered, 0);
        num.marker = Some("upperRoman".into());
        num.start = Some(3);
        let t = TextContent {
            paragraphs: vec![
                list_para("하나", ListKind::Bullet, 0),
                list_para("둘", ListKind::Bullet, 1),
                deep,
                num,
                Paragraph {
                    runs: vec![Run::plain("끝")],
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let mut out = String::new();
        render_text(&mut out, &t, None);
        // 수준 5 는 한 단계 깊게만 (수준 2) 들어간다
        assert!(
            out.contains("<ul><li style=\"text-align:left\">하나<ul><li style=\"text-align:left\">둘<ul><li"),
            "{out}"
        );
        assert!(out.contains("list-style-type:'■ '"), "{out}");
        assert!(
            out.contains(
                "</li></ul></li></ul></li></ul><ol start=\"3\"><li style=\"text-align:left;list-style-type:upper-roman\">넷</li></ol><p"
            ),
            "{out}"
        );
        assert_eq!(out.matches("<ul>").count(), out.matches("</ul>").count());
    }

    #[test]
    fn run_and_paragraph_formatting_render() {
        let p = Paragraph {
            runs: vec![Run {
                text: "x".into(),
                strike: true,
                underline: true,
                script: Some(Script::Super),
                size: Some(40.0),
                highlight: Some("#ffff00".into()),
                ..Default::default()
            }],
            indent: Some(48.0),
            first_line: Some(-24.0),
            space_before: Some(12.0),
            space_after: Some(0.0),
            ..Default::default()
        };
        let t = TextContent {
            paragraphs: vec![p],
            inset: Some(Insets {
                left: 10.0,
                top: 5.0,
                right: 10.0,
                bottom: 5.0,
            }),
            autofit: AutoFit::Shrink,
            ..Default::default()
        };
        let html = slide_html(&doc_with(Content::Text(t), Style::default()));
        for want in [
            "text-decoration:underline line-through",
            "background-color:#ffff00",
            "vertical-align:super;font-size:26px",
            "margin-top:12px;margin-bottom:0px;margin-left:48px;text-indent:-24px",
            "padding:5px 10px 5px 10px",
            "data-autofit=\"shrink\"",
        ] {
            assert!(html.contains(want), "{want} 없음: {html}");
        }
    }

    #[test]
    fn line_shape_uses_fill_as_stroke_and_flip_mirrors() {
        let style = Style {
            fill: Fill::Solid { color: "#ff0000".into() },
            ..Style::default()
        };
        let html = slide_html(&doc_with(shape(ShapeKind::Line), style.clone()));
        assert!(html.contains("stroke=\"#ff0000\" stroke-width=\"4\""));
        assert!(!html.contains("background:#ff0000"));
        let flipped = Content::Shape {
            shape: ShapeKind::LineArrow,
            adjust: vec![],
            flip_h: true,
            flip_v: false,
        };
        let html = slide_html(&doc_with(flipped, style));
        assert!(html.contains("scale(-1 1)"));
    }

    #[test]
    fn adjust_roundtrips_and_edit_info_flips_handles() {
        let c = Content::Shape {
            shape: ShapeKind::RoundRect,
            adjust: vec![0.3],
            flip_h: false,
            flip_v: true,
        };
        let j = serde_json::to_string(&c).unwrap();
        assert!(j.contains("\"adjust\":[0.3]") && j.contains("\"flipV\":true") && !j.contains("flipH"));
        assert_eq!(serde_json::from_str::<Content>(&j).unwrap(), c);
        // 예전 문서 (adjust 없음) 도 읽힌다
        let old: Content = serde_json::from_str(r#"{"type":"shape","shape":"heart"}"#).unwrap();
        assert_eq!(old, shape(ShapeKind::Heart));
        let info = crate::export::shapes::edit_info(ShapeKind::RoundRect, &[0.3], false, true, 200.0, 100.0);
        assert_eq!(info["v"], serde_json::json!([0.3]));
        // 뒤집으면 핸들도 아래쪽으로
        assert_eq!(info["h"][0]["a"], serde_json::json!([0.0, 100.0]));
    }

    #[test]
    fn icon_nodes_are_sanitized() {
        let node = |tag: &str, attrs: &[(&str, &str)]| SvgNode {
            tag: tag.into(),
            attrs: attrs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
        };
        let content = Content::Icon {
            name: "star".into(),
            nodes: vec![
                node("path", &[("d", "M12 2l3 7h7z"), ("onload", "alert(1)")]),
                node("script", &[("d", "x")]),
                node("circle", &[("cx", "12"), ("r", "1\"><script>")]),
            ],
            color: "#123456".into(),
            stroke_width: 2.0,
        };
        let html = slide_html(&doc_with(content, Style::default()));
        assert!(html.contains("<path d=\"M12 2l3 7h7z\"/>"));
        assert!(html.contains("<circle cx=\"12\"/>"));
        assert!(!html.contains("onload") && !html.contains("<script"));
        assert!(html.contains("stroke=\"#123456\""));
    }

    #[test]
    fn media_exports_video_and_audio_with_data_uri() {
        let mut doc = doc_with(
            Content::Video {
                asset_id: "a1".into(),
                media: MediaOptions {
                    autoplay: true,
                    looping: true,
                    ..Default::default()
                },
            },
            Style::default(),
        );
        let mut store = crate::assets::MemoryAssets::default();
        let a = crate::assets::register_asset(&mut doc, &mut store, AssetKind::Video, "video/mp4", vec![0, 1, 2], None);
        if let Content::Video { asset_id, .. } = &mut doc.slides[0].elements[0].content {
            *asset_id = a.id.clone();
        }
        let html = render_slide_fragment(&doc, &doc.slides[0].id, &DataUriResolver(&store)).unwrap();
        assert!(html.contains("<video data-asset-id=\""));
        assert!(html.contains("src=\"data:video/mp4;base64,AAEC\""));
        assert!(html.contains("data-sf-autoplay") && html.contains(" loop"));

        // 오디오 + 에셋 없음 → 자리 표시
        let doc = doc_with(
            Content::Audio {
                asset_id: "none".into(),
                media: MediaOptions::default(),
            },
            Style::default(),
        );
        let html = slide_html(&doc);
        assert!(html.contains("sf-audio") && html.contains("sf-media-missing"));

        // 내보낸 HTML 에서 비디오 바이트 복원 (왕복)
        let mut doc2 = doc_with(Content::Text(TextContent::default()), Style::default());
        let a = crate::assets::register_asset(&mut doc2, &mut store, AssetKind::Video, "video/mp4", vec![5, 6], None);
        doc2.slides[0].elements[0].content = Content::Video {
            asset_id: a.id.clone(),
            media: MediaOptions::default(),
        };
        let full = render_deck(&doc2, &DataUriResolver(&store), &ExportOptions::default());
        let (back, assets) = crate::import::html::import(&full).unwrap();
        assert_eq!(back, doc2);
        assert_eq!(crate::assets::AssetStore::get(&assets, &a.path), Some(&[5u8, 6][..]));
    }

    #[test]
    fn footer_uses_slide_override_then_deck_default() {
        let mut doc = Presentation::new("t");
        let s2 = doc.next_id("s");
        doc.slides.push(Slide::new(s2.clone()));
        doc.footer = Some(Footer {
            show_slide_number: true,
            show_footer: true,
            footer_text: "회사 <b>".into(),
            hide_on_first: true,
            ..Footer::default()
        });
        let first = render_slide_fragment(&doc, &doc.slides[0].id, &NoAssets).unwrap();
        assert!(!first.contains("sf-footer"));
        let second = render_slide_fragment(&doc, &s2, &NoAssets).unwrap();
        assert!(second.contains("<span class=\"sf-footer-num\">2</span>"));
        assert!(second.contains("회사 &lt;b&gt;"));

        doc.slide_mut(&s2).unwrap().footer = Some(Footer {
            show_date: true,
            auto_date: true,
            date_text: "2026-12-10".into(),
            ..Footer::default()
        });
        let second = render_slide_fragment(&doc, &s2, &NoAssets).unwrap();
        assert!(second.contains("data-sf-date=\"auto\">2026-12-10<"));
        assert!(!second.contains("sf-footer-num"));
    }

    #[test]
    fn text_effects_export_inline_css() {
        let mut doc = doc_with(Content::Text(TextContent::default()), Style::default());
        doc.slides[0].elements[0].effects = vec![
            Effect::TextOutline {
                color: "#000".into(),
                width: 2.0,
            },
            Effect::TextShadow {
                x: 0.0,
                y: 4.0,
                blur: 8.0,
                color: "rgb(0 0 0 / 0.3)".into(),
            },
        ];
        let html = slide_html(&doc);
        assert!(html.contains("sf-fx-text-outline") && html.contains("-webkit-text-stroke:2px #000"));
        assert!(html.contains("text-shadow:0px 4px 8px rgb(0 0 0 / 0.3)"));
    }

    #[test]
    fn insert_tab_model_json_roundtrip() {
        let mut doc = doc_with(
            Content::Audio {
                asset_id: "a1".into(),
                media: MediaOptions {
                    autoplay: true,
                    looping: false,
                    ..Default::default()
                },
            },
            Style::default(),
        );
        doc.footer = Some(Footer {
            show_date: true,
            ..Footer::default()
        });
        let json = doc.to_json().unwrap();
        assert!(json.contains("\"type\": \"audio\"") && json.contains("\"loop\": false"));
        assert_eq!(Presentation::from_json(&json).unwrap(), doc);
        // 새 필드가 없는 기존 JSON 도 읽힌다
        let old: serde_json::Value = serde_json::json!({
            "type": "video", "assetId": "a1"
        });
        let c: Content = serde_json::from_value(old).unwrap();
        assert_eq!(
            c,
            Content::Video {
                asset_id: "a1".into(),
                media: MediaOptions::default()
            }
        );
        let k: ShapeKind = serde_json::from_str("\"speechBubble\"").unwrap();
        assert_eq!(k, ShapeKind::SpeechBubble);
    }
}
