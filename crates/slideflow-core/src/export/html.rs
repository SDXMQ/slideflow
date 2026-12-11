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
    super::effects::push_css(&mut out, doc);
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
        super::effects::push_js(&mut out, doc);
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

/// `<head>` 공통 부분: charset, viewport, generator, 제목, 웹폰트 링크.
pub(crate) fn push_head_meta(out: &mut String, doc: &Presentation) {
    out.push_str("<!DOCTYPE html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"utf-8\">\n");
    out.push_str("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n");
    let _ = writeln!(out, "<meta name=\"generator\" content=\"SlideFlow {}\">", env!("CARGO_PKG_VERSION"));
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
    if let Some(bps) = crate::responsive::data_attr(doc) {
        let _ = write!(out, " data-breakpoints=\"{}\"", esc_attr(&bps));
    }
    for (attr, c) in [("data-pen-color", &doc.show.pen_color), ("data-laser-color", &doc.show.laser_color)] {
        if let Some(c) = c.as_deref().map(color).filter(|c| c != "transparent") {
            let _ = write!(out, " {attr}=\"{}\"", esc_attr(&c));
        }
    }
    out.push_str(">\n");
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
    super::objects::push_model_sources(&mut out, doc, assets);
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
        let _ = write!(out, "<style data-sf-responsive>{bp}</style>\n");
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

fn render_slide(out: &mut String, doc: &Presentation, slide: &Slide, assets: &dyn AssetResolver) {
    let start = out.len();
    render_slide_body(out, doc, slide, assets);
    // SVG 속성은 CSS 변수를 못 읽으므로 디자인 토큰 값으로
    if !doc.tokens.is_empty() {
        let tail = out.split_off(start);
        out.push_str(&crate::tokens::resolve_svg_attrs(doc, &tail));
    }
}

fn render_slide_body(out: &mut String, doc: &Presentation, slide: &Slide, assets: &dyn AssetResolver) {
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
    super::effects::render_ambient(out, slide);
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

/// 오토 레이아웃 자식을 부모 안에 그리기 위한 슬라이드 정보.
struct Flow<'a> {
    tree: &'a crate::layout::Tree<'a>,
    seq: &'a [Vec<u32>],
}

fn render_element(out: &mut String, doc: &Presentation, el: &Element, assets: &dyn AssetResolver, seq: &[u32]) {
    render_element_in(out, doc, el, assets, seq, None, None);
}

/// `parent`: 이 요소가 오토 레이아웃 자식이면 부모 프레임의 레이아웃 (위치 대신 flex·grid 항목 CSS).
fn render_element_in(
    out: &mut String,
    doc: &Presentation,
    el: &Element,
    assets: &dyn AssetResolver,
    seq: &[u32],
    flow: Option<&Flow>,
    parent: Option<&AutoLayout>,
) {
    let kind_class = match &el.content {
        Content::Text(_) => "sf-text",
        Content::Shape { .. } => "sf-shape",
        Content::Image { .. } => "sf-image",
        Content::Ink { .. } => "sf-ink",
        Content::Icon { .. } => "sf-icon",
        Content::Video { .. } => "sf-video",
        Content::Audio { .. } => "sf-audio",
        Content::Table(_) => "sf-table",
        Content::Chart(_) => "sf-chart",
        Content::Diagram(_) => "sf-diagram",
        Content::Equation(_) => "sf-equation",
        Content::Model3d(_) => "sf-model",
        Content::Frame(_) => "sf-frame",
        Content::Zoom(_) => "sf-zoom",
    };
    let mut classes = vec!["sf-el", kind_class];
    let mut css = match parent {
        Some(l) => {
            classes.push("sf-flow");
            flow_item_css(el, l)
        }
        None => frame_css(&el.frame),
    };
    let mut fx_attrs = String::new();
    style_css(&mut css, &el.style, &el.content);
    if let Content::Frame(fc) = &el.content {
        if fc.layout.is_active() {
            classes.push("sf-layout");
            layout_css(&mut css, &fc.layout);
        }
        if fc.clip {
            css.push_str("overflow:hidden;");
        }
    }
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
            Effect::TextOutline { color: c, width } => {
                classes.push("sf-fx-text-outline");
                let _ = write!(css, "-webkit-text-stroke:{}px {};paint-order:stroke fill;", num(*width), color(c));
            }
            Effect::TextShadow { x, y, blur, color: c } => {
                classes.push("sf-fx-text-shadow");
                let _ = write!(css, "text-shadow:{}px {}px {}px {};", num(*x), num(*y), num(*blur), color(c));
            }
            Effect::Reflection { opacity, size, gap } => {
                classes.push("sf-fx-reflection");
                css.push_str(&reflection_css(*opacity, *size, *gap));
            }
            // JS 효과 (runtime/effects): export/effects.rs
            _ => super::effects::element_fx(fx, &mut fx_attrs, &mut css, &mut classes),
        }
    }
    if matches!(el.content, Content::Zoom(_)) {
        css.push_str("overflow:hidden;cursor:pointer;");
    }
    if el.start_hidden {
        classes.push("sf-int-hidden");
    }
    // 화면 채우기 위치 기준 (런타임이 data-fit="fill" 일 때만 쓴다)
    let mut anchor_attrs = String::new();
    if let Some(a) = el.anchor.filter(|_| parent.is_none()) {
        let _ = write!(anchor_attrs, " data-ax=\"{}\" data-ay=\"{}\"", a.x.as_str(), a.y.as_str());
        if a.x == AnchorX::Stretch {
            let _ = write!(css, "--sf-ew:{}px;", num(el.frame.w));
        }
        if a.y == AnchorY::Stretch {
            let _ = write!(css, "--sf-eh:{}px;", num(el.frame.h));
        }
    }
    // 프론트엔드 모드 웹 속성: 클래스는 뒤에 붙이고, 요소 CSS 는 인라인 스타일 맨 끝에 둬서 앞 선언을 덮는다.
    let mut class_list = classes.join(" ");
    for c in el.web.classes.iter().filter(|c| crate::model::is_web_name(c)) {
        class_list.push(' ');
        class_list.push_str(c);
    }
    if !el.web.css.is_empty() {
        let user = el.web.css.trim();
        if !css.is_empty() && !css.ends_with(';') {
            css.push(';');
        }
        css.push_str(user);
    }
    let id_attr = if crate::model::is_web_name(&el.web.html_id) {
        format!(" id=\"{}\"", el.web.html_id)
    } else {
        String::new()
    };
    let _ = write!(
        out,
        "<div class=\"{}\"{} data-el-id=\"{}\"{} style=\"{}\"",
        class_list,
        id_attr,
        esc_attr(&el.id),
        anchor_attrs,
        esc_attr(&css)
    );
    out.push_str(&fx_attrs);
    if let Content::Text(t) = &el.content {
        match t.autofit {
            AutoFit::None => {}
            AutoFit::Shrink => out.push_str(" data-autofit=\"shrink\""),
            AutoFit::Resize => out.push_str(" data-autofit=\"resize\""),
        }
    }
    push_interactions(out, el);
    if let Content::Zoom(z) = &el.content {
        push_zoom_attrs(out, doc, z);
    }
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
    let extended = |a: &Animation| a.to.is_some() || a.color.is_some() || a.amount.is_some() || !a.sequence.is_as_one();
    if el.animations.len() > 1 || el.animations.iter().any(extended) {
        let list: Vec<String> = el
            .animations
            .iter()
            .zip(seq)
            .map(|(a, n)| {
                let to = match a.to.filter(|t| t.is_valid()) {
                    Some(t) => format!(
                        ",\"to\":{{\"x\":{},\"y\":{},\"sx\":{},\"sy\":{},\"r\":{},\"o\":{}}}",
                        num(t.x),
                        num(t.y),
                        num(t.scale_x),
                        num(t.scale_y),
                        num(t.rotate),
                        num(t.opacity)
                    ),
                    None => String::new(),
                };
                let mut more = String::new();
                if let Some(c) = &a.color {
                    // color() 가 안전한 색만 통과시키므로 JSON 문자열로 그대로 넣어도 된다
                    let _ = write!(more, ",\"color\":\"{}\"", color(c).replace(['"', '\\'], ""));
                }
                if let Some(v) = a.amount.filter(|v| v.is_finite()) {
                    let _ = write!(more, ",\"amount\":{}", num(v.clamp(0.0, 1.0)));
                }
                if a.sequence == AnimSequence::ByParagraph {
                    more.push_str(",\"seq\":\"paragraph\"");
                }
                format!(
                    "{{\"preset\":\"{}\",\"trigger\":\"{}\",\"delay\":{},\"duration\":{},\"easing\":\"{}\",\"order\":{}{to}{more}}}",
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
    render_fill_image(out, doc, el, assets);
    match &el.content {
        Content::Text(t) => render_text(out, t),
        Content::Shape { shape, adjust, .. } => {
            if !super::shapes::css_drawn(*shape, adjust) {
                let img = fill_image(doc, el, assets).map(|(_, url, fit)| (url, fit));
                super::shapes::render_svg(out, el, img.as_ref().map(|(u, f)| (u.as_str(), *f)));
            }
        }
        Content::Icon {
            nodes,
            color: c,
            stroke_width,
            ..
        } => render_icon(out, nodes, c, *stroke_width),
        Content::Video { asset_id, media } | Content::Audio { asset_id, media } => {
            let tag = if matches!(el.content, Content::Video { .. }) {
                "video"
            } else {
                "audio"
            };
            match doc.asset(asset_id).and_then(|a| assets.url(a).map(|u| (a, u))) {
                Some((asset, url)) => {
                    let style = if tag == "video" {
                        "width:100%;height:100%;object-fit:contain;background:#000;display:block"
                    } else {
                        "width:100%;height:100%;display:block"
                    };
                    let _ = write!(
                        out,
                        "<{tag} data-asset-id=\"{}\" src=\"{}\" controls playsinline preload=\"metadata\" data-noadvance{}{} style=\"{style}\"></{tag}>",
                        esc_attr(&asset.id),
                        esc_attr(&url),
                        if media.autoplay { " data-sf-autoplay" } else { "" },
                        if media.looping { " loop" } else { "" },
                    );
                }
                None => {
                    let _ = write!(
                        out,
                        "<div class=\"sf-media-missing\">{}</div>",
                        if tag == "video" { "비디오" } else { "오디오" }
                    );
                }
            }
        }
        Content::Image { asset_id, alt, crop, mask } => {
            if let Some((asset, url)) = doc.asset(asset_id).and_then(|a| assets.url(a).map(|u| (a, u))) {
                render_image(out, el, asset, &url, alt, crop, *mask);
            }
        }
        Content::Ink {
            view_width,
            view_height,
            strokes,
        } => render_ink(out, *view_width, *view_height, strokes),
        Content::Table(t) => super::objects::render_table(out, t, &doc.theme),
        Content::Chart(c) => super::chart::render_chart(out, c, &doc.theme, el.frame.w, el.frame.h),
        Content::Diagram(d) => super::diagram::render_diagram(out, d, &doc.theme, el.frame.w, el.frame.h),
        Content::Equation(e) => super::objects::render_equation(out, e),
        Content::Model3d(m) => super::objects::render_model3d(out, doc, m, assets),
        Content::Zoom(z) => render_zoom(out, doc, el, z, assets),
        Content::Frame(fc) => {
            if let Some(f) = flow
                && fc.layout.is_active()
                && let Some(fi) = f.tree.index_of(&el.id)
            {
                out.push('\n');
                for &ci in f.tree.children_of(fi) {
                    let child = &f.tree.slide.elements[ci];
                    render_element_in(out, doc, child, assets, &f.seq[ci], Some(f), Some(&fc.layout));
                }
            }
        }
    }
    out.push_str("</div>\n");
}

/// 확대/축소 개체 속성: 확대해 갈 슬라이드, 돌아올 기준(구역 끝) 슬라이드, 돌아오기.
/// 런타임이 누르면 확대해 넘어가고, 끝 슬라이드를 마치면 이 슬라이드로 돌아온다.
fn push_zoom_attrs(out: &mut String, doc: &Presentation, z: &ZoomContent) {
    let end = if z.section {
        zoom_section_end(doc, &z.slide_id)
    } else {
        z.slide_id.clone()
    };
    let _ = write!(
        out,
        " data-zoom-target=\"{}\" data-zoom-end=\"{}\" data-noadvance role=\"button\" tabindex=\"0\"",
        esc_attr(&z.slide_id),
        esc_attr(&end)
    );
    if z.return_to_zoom {
        out.push_str(" data-zoom-return");
    }
}

/// `first` 에서 시작하는 구역의 마지막 (보이는) 슬라이드. 구역이 없으면 `first`.
pub fn zoom_section_end(doc: &Presentation, first: &str) -> Id {
    let Some(start) = doc.slides.iter().position(|s| s.id == first) else {
        return first.to_string();
    };
    if !doc.sections.iter().any(|s| s.first == first) {
        return first.to_string();
    }
    let next = doc
        .sections
        .iter()
        .filter_map(|s| doc.slides.iter().position(|x| x.id == s.first))
        .filter(|&i| i > start)
        .min()
        .unwrap_or(doc.slides.len());
    doc.slides[start..next]
        .iter()
        .rev()
        .find(|s| !s.hidden)
        .map(|s| s.id.clone())
        .unwrap_or_else(|| first.to_string())
}

/// 확대/축소 축소판: 대상 슬라이드를 애니메이션·인터랙션 없이 그려 개체 크기로 줄인다 (비율 유지, 가운데).
/// 대상 안의 확대/축소 개체는 빼서 서로 가리켜도 끝없이 그리지 않는다.
fn render_zoom(out: &mut String, doc: &Presentation, el: &Element, z: &ZoomContent, assets: &dyn AssetResolver) {
    let Some(target) = doc.slide(&z.slide_id) else {
        out.push_str("<div class=\"sf-zoom-missing\" style=\"position:absolute;inset:0;display:grid;place-items:center;background:#eee;color:#888\">슬라이드 없음</div>");
        return;
    };
    let mut slide = target.clone();
    slide.notes.clear();
    slide.memos.clear();
    slide.elements.retain(|e| !matches!(e.content, Content::Zoom(_)));
    for e in &mut slide.elements {
        e.animations.clear();
        e.interactions.clear();
        e.start_hidden = false;
        e.web.html_id.clear();
    }
    let mut inner = String::new();
    render_slide(&mut inner, doc, &slide, assets);
    // 쇼의 슬라이드·개체로 잡히지 않게 이름을 바꾼다
    let mut inner = inner
        .replacen(
            "<section class=\"sf-slide\"",
            "<div class=\"sf-zoom-slide\" aria-hidden=\"true\"",
            1,
        )
        .replacen(" style=\"", " style=\"position:absolute;inset:0;overflow:hidden;", 1)
        .replace(" data-slide-id=", " data-zoom-slide=")
        .replace(" data-el-id=", " data-zoom-el=");
    if let Some(i) = inner.rfind("</section>") {
        inner.replace_range(i..i + "</section>".len(), "</div>");
    }
    let Size { width, height } = doc.meta.size;
    let (w, h) = (width as f32, height as f32);
    let s = (el.frame.w / w).min(el.frame.h / h).max(0.0);
    let _ = write!(
        out,
        "<div class=\"sf-zoom-view\" style=\"position:absolute;left:{}px;top:{}px;width:{}px;height:{}px;transform:scale({});transform-origin:0 0;pointer-events:none\">{inner}</div>",
        num((el.frame.w - w * s) / 2.0),
        num((el.frame.h - h * s) / 2.0),
        num(w),
        num(h),
        num(s)
    );
}

/// 오토 레이아웃 프레임의 CSS (layout.rs 계산과 같은 규칙).
fn layout_css(css: &mut String, l: &AutoLayout) {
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
fn flow_item_css(el: &Element, parent: &AutoLayout) -> String {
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

/// 그림: 자르기(원본 대비 비율)와 도형 모양 오리기.
fn render_image(out: &mut String, el: &Element, asset: &Asset, url: &str, alt: &str, crop: &ImageCrop, mask: Option<ShapeKind>) {
    let f = &el.frame;
    let clip = mask.map(|k| super::shapes::clip_path(k, f.w, f.h)).filter(|(d, _)| !d.is_empty());
    let clip_css = match &clip {
        Some((d, true)) => format!(";clip-path:path(evenodd,'{d}')"),
        Some((d, false)) => format!(";clip-path:path('{d}')"),
        None => String::new(),
    };
    let filter_css = picture_filter_css(&el.effects);
    let img = |out: &mut String, style: &str| {
        let _ = write!(
            out,
            "<img alt=\"{}\" data-asset-id=\"{}\" src=\"{}\" style=\"{style}{filter_css}\">",
            esc_attr(alt),
            esc_attr(&asset.id),
            esc_attr(url)
        );
    };
    match crop.visible() {
        Some((l, t, vw, vh)) => {
            let _ = write!(
                out,
                "<div class=\"sf-crop\" style=\"position:absolute;inset:0;overflow:hidden;border-radius:inherit{clip_css}\">"
            );
            img(
                out,
                &format!(
                    "position:absolute;max-width:none;max-height:none;left:{}%;top:{}%;width:{}%;height:{}%;object-fit:fill",
                    num(-l / vw * 100.0),
                    num(-t / vh * 100.0),
                    num(100.0 / vw),
                    num(100.0 / vh)
                ),
            );
            out.push_str("</div>");
        }
        None => img(
            out,
            &format!("width:100%;height:100%;object-fit:cover;border-radius:inherit{clip_css}"),
        ),
    }
    // 오린 모양의 테두리
    if let (Some((d, _)), Some(b)) = (&clip, &el.style.border) {
        let dash = match b.style {
            BorderStyle::Solid => String::new(),
            BorderStyle::Dashed => format!(" stroke-dasharray=\"{0} {0}\"", num(b.width.max(0.5) * 3.0)),
            BorderStyle::Dotted => format!(
                " stroke-dasharray=\"0.01 {}\" stroke-linecap=\"round\"",
                num(b.width.max(0.5) * 2.0)
            ),
        };
        let _ = write!(
            out,
            "<svg class=\"sf-crop-line\" viewBox=\"0 0 {} {}\" width=\"100%\" height=\"100%\" preserveAspectRatio=\"none\" style=\"position:absolute;inset:0;overflow:visible;pointer-events:none\" aria-hidden=\"true\"><path d=\"{d}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{}\"{dash}/></svg>",
            num(f.w),
            num(f.h),
            color(&b.color),
            num(b.width.max(0.0))
        );
    }
}

fn render_text(out: &mut String, t: &TextContent) {
    let justify = match t.vertical_align {
        VerticalAlign::Top => "flex-start",
        VerticalAlign::Middle => "center",
        VerticalAlign::Bottom => "flex-end",
    };
    let _ = write!(
        out,
        "<div class=\"sf-text-body\" style=\"display:flex;flex-direction:column;justify-content:{justify};width:100%;height:100%"
    );
    if let Some(i) = &t.inset {
        let px = |v: f32| num(if v.is_finite() { v.clamp(0.0, 2000.0) } else { 0.0 });
        let _ = write!(
            out,
            ";box-sizing:border-box;padding:{}px {}px {}px {}px",
            px(i.top),
            px(i.right),
            px(i.bottom),
            px(i.left)
        );
    }
    out.push_str("\">");
    // 열린 목록들 (바깥부터). 각 목록의 마지막 <li> 는 아직 닫지 않았다 (안쪽 목록이 그 안에 들어간다).
    let mut open: Vec<ListKind> = vec![];
    for p in &t.paragraphs {
        match p.list {
            Some(kind) => {
                let depth = (p.level.min(MAX_LIST_LEVEL) as usize + 1).min(open.len() + 1);
                while open.len() > depth {
                    close_list(out, open.pop());
                }
                if open.len() == depth {
                    if open[depth - 1] == kind {
                        out.push_str("</li>");
                    } else {
                        close_list(out, open.pop());
                    }
                }
                if open.len() < depth {
                    open_list(out, kind, p.start);
                    open.push(kind);
                }
                out.push_str("<li");
            }
            None => {
                while let Some(k) = open.pop() {
                    close_list(out, Some(k));
                }
                out.push_str("<p");
            }
        }
        let _ = write!(out, " style=\"text-align:{}", align_css(p.align));
        paragraph_css(out, p);
        out.push_str("\">");
        if p.runs.iter().all(|r| r.text.is_empty()) {
            out.push_str("<br>");
        }
        for r in &p.runs {
            render_run(out, r);
        }
        if p.list.is_none() {
            out.push_str("</p>");
        }
    }
    while let Some(k) = open.pop() {
        close_list(out, Some(k));
    }
    out.push_str("</div>");
}

fn open_list(out: &mut String, kind: ListKind, start: Option<u32>) {
    match kind {
        ListKind::Bullet => out.push_str("<ul>"),
        ListKind::Ordered => match start.filter(|s| *s != 1) {
            Some(s) => {
                let _ = write!(out, "<ol start=\"{}\">", s.min(99_999));
            }
            None => out.push_str("<ol>"),
        },
    }
}

/// 마지막 <li> 와 목록을 닫는다.
fn close_list(out: &mut String, list: Option<ListKind>) {
    match list {
        Some(ListKind::Bullet) => out.push_str("</li></ul>"),
        Some(ListKind::Ordered) => out.push_str("</li></ol>"),
        None => {}
    }
}

/// 번호 형식 이름 → CSS list-style-type
pub fn number_style_css(name: &str) -> Option<&'static str> {
    Some(match name {
        "decimal" => "decimal",
        "lowerAlpha" => "lower-alpha",
        "upperAlpha" => "upper-alpha",
        "lowerRoman" => "lower-roman",
        "upperRoman" => "upper-roman",
        "hangul" => "hangul",
        "hangulConsonant" => "hangul-consonant",
        _ => return None,
    })
}

/// 문단 서식 (줄 간격·간격·들여쓰기·목록 기호). style 속성 안에 이어 쓴다.
fn paragraph_css(out: &mut String, p: &Paragraph) {
    let fin = |v: Option<f32>| v.filter(|v| v.is_finite());
    if let Some(lh) = fin(p.line_height).filter(|v| *v > 0.0) {
        let _ = write!(out, ";line-height:{}", num(lh.clamp(0.5, 5.0)));
    }
    if let Some(v) = fin(p.space_before) {
        let _ = write!(out, ";margin-top:{}px", num(v.clamp(0.0, 1000.0)));
    }
    if let Some(v) = fin(p.space_after) {
        let _ = write!(out, ";margin-bottom:{}px", num(v.clamp(0.0, 1000.0)));
    }
    if let Some(v) = fin(p.indent) {
        let _ = write!(out, ";margin-left:{}px", num(v.clamp(-1000.0, 2000.0)));
    }
    if let Some(v) = fin(p.first_line) {
        let _ = write!(out, ";text-indent:{}px", num(v.clamp(-1000.0, 1000.0)));
    }
    let Some(kind) = p.list else { return };
    // 목록 기호는 <li> 글자 크기를 따르므로 첫 글자 크기에 맞춘다
    if let Some(size) = p.runs.first().and_then(|r| r.size).filter(|s| s.is_finite() && *s > 0.0) {
        let _ = write!(out, ";font-size:{}px", num(size));
    }
    let Some(m) = p.marker.as_deref() else { return };
    match kind {
        ListKind::Ordered => {
            if let Some(css) = number_style_css(m) {
                let _ = write!(out, ";list-style-type:{css}");
            }
        }
        ListKind::Bullet => {
            // 글자 하나만, CSS 문자열로
            if let Some(c) = m.chars().find(|c| !c.is_control() && !matches!(c, '"' | '\\' | '<' | '>' | '&')) {
                let _ = write!(out, ";list-style-type:'{c} '");
            }
        }
    }
}

fn render_run(out: &mut String, r: &Run) {
    if r.text.is_empty() {
        return;
    }
    let mut css = String::new();
    match r.weight {
        Some(w) => {
            let _ = write!(css, "font-weight:{};", w.clamp(100, 900));
        }
        None if r.bold => css.push_str("font-weight:700;"),
        None => {}
    }
    if r.italic {
        css.push_str("font-style:italic;");
    }
    match (r.underline, r.strike) {
        (true, true) => css.push_str("text-decoration:underline line-through;"),
        (true, false) => css.push_str("text-decoration:underline;"),
        (false, true) => css.push_str("text-decoration:line-through;"),
        _ => {}
    }
    if let Some(h) = &r.highlight {
        let _ = write!(css, "background-color:{};", color(h));
    }
    if let Some(c) = &r.color {
        let _ = write!(css, "color:{};", color(c));
    }
    match (r.script, r.size) {
        (Some(sc), size) => {
            let _ = write!(
                css,
                "vertical-align:{};font-size:{};",
                if sc == Script::Super { "super" } else { "sub" },
                size.map(|s| format!("{}px", num(s * 0.65))).unwrap_or_else(|| "0.65em".into())
            );
        }
        (None, Some(s)) => {
            let _ = write!(css, "font-size:{}px;", num(s));
        }
        (None, None) => {}
    }
    if let Some(f) = &r.font {
        let _ = write!(css, "font-family:{};", css_font_name(f));
    }
    if let Some(ls) = r.letter_spacing.filter(|v| v.is_finite() && *v != 0.0) {
        let _ = write!(css, "letter-spacing:{}em;", num(ls.clamp(-0.5, 2.0)));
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

/// 아이콘 SVG 에 허용하는 태그와 속성.
const ICON_TAGS: [&str; 7] = ["path", "circle", "ellipse", "line", "polyline", "polygon", "rect"];
const ICON_ATTRS: [&str; 15] = [
    "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points",
];

fn render_icon(out: &mut String, nodes: &[SvgNode], c: &str, stroke_width: f32) {
    let _ = write!(
        out,
        "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"{}\" stroke-width=\"{}\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:block;width:100%;height:100%\">",
        color(c),
        num(stroke_width.clamp(0.25, 6.0))
    );
    for n in nodes {
        if !ICON_TAGS.contains(&n.tag.as_str()) {
            continue;
        }
        let _ = write!(out, "<{}", n.tag);
        for (k, v) in &n.attrs {
            let ok = ICON_ATTRS.contains(&k.as_str())
                && v.len() <= 8192
                && v.chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, ' ' | ',' | '.' | '-'));
            if ok {
                let _ = write!(out, " {k}=\"{v}\"");
            }
        }
        out.push_str("/>");
    }
    out.push_str("</svg>");
}

/// 머리글/바닥글. 슬라이드 설정이 없으면 문서 기본값.
fn render_footer(out: &mut String, doc: &Presentation, slide: &Slide) {
    let Some(f) = slide.footer.as_ref().or(doc.footer.as_ref()) else {
        return;
    };
    let index = doc.slide_index(&slide.id).unwrap_or(0);
    if (f.hide_on_first && index == 0) || !(f.show_date || f.show_footer || f.show_slide_number) {
        return;
    }
    out.push_str("<div class=\"sf-footer\">");
    if f.show_date {
        let _ = write!(
            out,
            "<span class=\"sf-footer-date\"{}>{}</span>",
            if f.auto_date { " data-sf-date=\"auto\"" } else { "" },
            esc_text(&f.date_text)
        );
    }
    if f.show_footer {
        let _ = write!(out, "<span class=\"sf-footer-text\">{}</span>", esc_text(&f.footer_text));
    }
    if f.show_slide_number {
        let _ = write!(out, "<span class=\"sf-footer-num\">{}</span>", index + 1);
    }
    out.push_str("</div>\n");
}

fn frame_css(f: &Frame) -> String {
    let mut s = format!("left:{}px;top:{}px;width:{}px;height:{}px;", num(f.x), num(f.y), num(f.w), num(f.h));
    if f.rotation != 0.0 {
        let _ = write!(s, "transform:rotate({}deg);", num(f.rotation));
    }
    s
}

/// SVG 로 그리는 도형인지 (사각형·타원 등 CSS 로 그리는 도형이 아닌 것)
fn is_svg_shape(el: &Element) -> bool {
    matches!(&el.content, Content::Shape { shape, adjust, .. } if !super::shapes::css_drawn(*shape, adjust))
}

/// 그림 채우기의 에셋과 주소 (채울 수 없는 요소·없는 에셋이면 None)
fn fill_image<'a>(doc: &'a Presentation, el: &Element, assets: &dyn AssetResolver) -> Option<(&'a Asset, String, ImageFit)> {
    let Fill::Image { asset_id, fit } = &el.style.fill else {
        return None;
    };
    let fillable =
        matches!(&el.content, Content::Text(_)) || matches!(&el.content, Content::Shape { shape, .. } if *shape != ShapeKind::Line);
    if !fillable {
        return None;
    }
    let asset = doc.asset(asset_id)?;
    Some((asset, assets.url(asset)?, *fit))
}

/// 그림 채우기: 텍스트 상자·CSS 도형 뒤에 깔리는 `<img>`. 둥근 모서리는 `border-radius:inherit` 로 같이
/// 잘린다. 뒤따르는 내용은 런타임 CSS 가 위로 올린다. SVG 도형은 SVG 패턴으로 칠한다 (shapes::render_svg).
fn render_fill_image(out: &mut String, doc: &Presentation, el: &Element, assets: &dyn AssetResolver) {
    if is_svg_shape(el) {
        return;
    }
    if let Some((asset, url, fit)) = fill_image(doc, el, assets) {
        let _ = write!(
            out,
            "<img class=\"sf-fill-img\" alt=\"\" data-asset-id=\"{}\" src=\"{}\" style=\"object-fit:{}{}\">",
            esc_attr(&asset.id),
            esc_attr(&url),
            fit.css(),
            picture_filter_css(&el.effects)
        );
    }
}

/// 그림 보정을 `<img>` 인라인 스타일 뒤에 붙일 `;filter:…` (없으면 빈 문자열)
fn picture_filter_css(effects: &[Effect]) -> String {
    match Effect::picture_filter(effects) {
        Some(f) => format!(";filter:{}", esc_attr(&f)),
        None => String::new(),
    }
}

fn style_css(css: &mut String, st: &Style, content: &Content) {
    // SVG 로 그리는 도형: 채우기·테두리·그림자는 SVG 쪽 (그림자는 drop-shadow)
    // 도형 모양으로 오린 그림도 같다: 사각 배경·테두리 대신 오린 모양을 따른다 (테두리는 SVG 로 덧그림)
    let svg_shape = matches!(content, Content::Shape { shape, adjust, .. } if !super::shapes::css_drawn(*shape, adjust))
        || matches!(content, Content::Image { mask: Some(_), .. });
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

fn background_css(bg: &Background) -> String {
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

fn font_css_urls(doc: &Presentation) -> BTreeSet<String> {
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

fn safe_link(l: &str) -> bool {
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

/// 인터랙션: data-int (JSON). 키보드로도 쓰도록 초점을 받고, 클릭 동작이 있으면 버튼 역할.
/// 클릭이 슬라이드 넘김으로 새지 않게 data-noadvance.
fn push_interactions(out: &mut String, el: &Element) {
    if el.start_hidden {
        out.push_str(" data-int-hidden");
    }
    let list: Vec<&Interaction> = el.interactions.iter().filter(|i| i.action.is_valid()).collect();
    if list.is_empty() {
        return;
    }
    let json = serde_json::to_string(&list).unwrap_or_default();
    let _ = write!(out, " data-int=\"{}\" data-noadvance tabindex=\"0\"", esc_attr(&json));
    if list.iter().any(|i| i.trigger == InteractionTrigger::Click) {
        out.push_str(" role=\"button\"");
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
        AnimPreset::FillColor => "fill-color",
        AnimPreset::FontColor => "font-color",
        AnimPreset::Transparency => "transparency",
        AnimPreset::Underline => "underline",
        AnimPreset::Wave => "wave",
        AnimPreset::MoveTo => "move-to",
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

// ---------- 메모 ----------

pub(crate) fn without_memos(doc: &Presentation) -> Presentation {
    let mut d = doc.clone();
    d.slides.iter_mut().for_each(|s| s.memos.clear());
    d
}

/// 메모를 `<section>` 맨 앞에 HTML 주석으로. 화면에는 그려지지 않고 소스에서만 보인다.
fn render_memos(out: &mut String, memos: &[Memo]) {
    for m in memos {
        let mut head = format!("sf-memo {}", m.id);
        if let Some(a) = m.author.as_deref().filter(|a| !a.is_empty()) {
            let _ = write!(head, " | {a}");
        }
        if let Some(t) = m.created_at.as_deref().filter(|t| !t.is_empty()) {
            let _ = write!(head, " | {t}");
        }
        let _ = writeln!(out, "<!-- {}\n{} -->", comment_safe(&head), comment_safe(&m.text));
    }
}

/// HTML 주석 안에 넣어도 주석이 일찍 끝나지 않게 한다.
/// - `--` 는 `- -` 로 벌린다 (`-->`, `--!>`, `<!--` 모두 `--` 를 포함).
/// - `<` 는 `&lt;` 로 (주석 안의 `<script` 등이 소스 추출·파서를 혼동시키지 않도록).
/// - 끝이 `-` 이면 공백을 붙인다 (뒤의 ` -->` 와 합쳐지지 않게).
pub fn comment_safe(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    let mut prev_dash = false;
    for c in s.chars() {
        match c {
            '-' if prev_dash => o.push_str(" -"),
            '<' => o.push_str("&lt;"),
            _ => o.push(c),
        }
        prev_dash = c == '-';
    }
    if o.ends_with('-') {
        o.push(' ');
    }
    o
}

// ---------- 잉크 ----------

/// 잉크를 인라인 SVG 로. viewBox 를 frame 에 `preserveAspectRatio="none"` 으로 늘린다
/// (리사이즈 시 선 굵기도 함께 스케일 — `vector-effect` 는 부모 CSS transform 처리가
/// 브라우저마다 달라 쓰지 않는다). 획 끝이 frame 밖으로 약간 나가도 보이게 overflow:visible.
fn render_ink(out: &mut String, vw: f32, vh: f32, strokes: &[Stroke]) {
    // 형광펜은 아래 내용과 곱하기 혼합. <svg> 루트는 격리 그룹이라 path 가 아닌 svg 에 건다.
    let blend = if strokes.iter().any(|s| s.highlighter) {
        "mix-blend-mode:multiply;"
    } else {
        ""
    };
    let _ = write!(
        out,
        "<svg class=\"sf-ink-svg\" viewBox=\"0 0 {} {}\" preserveAspectRatio=\"none\" width=\"100%\" height=\"100%\" style=\"display:block;overflow:visible;{blend}\" aria-hidden=\"true\">",
        num(vw.max(1.0)),
        num(vh.max(1.0))
    );
    for s in strokes {
        let _ = write!(
            out,
            "<path d=\"{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{}\" stroke-linecap=\"round\" stroke-linejoin=\"round\"",
            ink_path(&s.points),
            color(&s.color),
            num(s.width.max(0.1))
        );
        if s.opacity < 1.0 {
            let _ = write!(out, " stroke-opacity=\"{}\"", num(s.opacity.clamp(0.0, 1.0)));
        }
        if s.highlighter {
            out.push_str(" class=\"sf-ink-hl\"");
        }
        out.push_str("/>");
    }
    out.push_str("</svg>");
}

/// 점 목록 → 부드러운 SVG 경로. 중간점을 끝점으로 하는 2차 베지어 연결
/// (UI 미리보기 `ui/src/ink/geometry.ts` 의 `inkPath` 와 같은 알고리즘).
pub fn ink_path(points: &[[f32; 2]]) -> String {
    let p = |q: [f32; 2]| format!("{} {}", num(q[0]), num(q[1]));
    match points {
        [] => String::new(),
        [a] => format!("M{}l0 0", p(*a)),
        [a, b] => format!("M{}L{}", p(*a), p(*b)),
        _ => {
            let mut d = format!("M{}", p(points[0]));
            for i in 1..points.len() - 1 {
                let (c, n) = (points[i], points[i + 1]);
                let mid = [(c[0] + n[0]) / 2.0, (c[1] + n[1]) / 2.0];
                let _ = write!(d, "Q{} {}", p(c), p(mid));
            }
            let _ = write!(d, "L{}", p(points[points.len() - 1]));
            d
        }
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
        render_text(&mut out, &t);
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
        let info = super::super::shapes::edit_info(ShapeKind::RoundRect, &[0.3], false, true, 200.0, 100.0);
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
