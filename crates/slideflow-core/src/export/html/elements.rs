//! 슬라이드 요소(텍스트·도형·그림·비디오·표·차트·프레임·줌·잉크·메모) HTML 조각 생성.

use std::fmt::Write as _;

use crate::export::{chart, diagram, effects, objects, shapes};
use crate::model::*;

use super::css::{
    anim_name, color, easing_css, esc_attr, esc_text, fill_image, flow_item_css, frame_css, is_svg_shape, layout_css, linear_gradient, num,
    picture_filter_css, reflection_css, sound_name, style_css, trigger_name,
};
use super::text::render_text;
use super::{AssetResolver, render_slide};

/// 요소별 애니메이션의 슬라이드 안 재생 순번. `결과[요소 인덱스][애니메이션 인덱스]` = 순번.
/// 정렬 키: (`Animation::order`, 요소 z 순서, 요소 안 인덱스).
/// `data-anims` 항목의 고급 옵션 (반복·되감기·애니메이션 후·트리거). 생략된 값은 쓰지 않는다.
fn push_anim_options(out: &mut String, o: &AnimOptions) {
    if !o.is_valid() {
        return;
    }
    match o.repeat_until {
        Some(RepeatUntil::NextClick) => out.push_str(",\"until\":\"click\""),
        Some(RepeatUntil::EndOfSlide) => out.push_str(",\"until\":\"end\""),
        None => {
            if let Some(n) = o.repeat.filter(|n| *n > 1) {
                let _ = write!(out, ",\"repeat\":{n}");
            }
        }
    }
    if o.rewind {
        out.push_str(",\"rewind\":true");
    }
    match o.after {
        Some(AfterAnim::Hide) => out.push_str(",\"after\":\"hide\""),
        Some(AfterAnim::HideOnClick) => out.push_str(",\"after\":\"hide-click\""),
        Some(AfterAnim::Dim) => {
            out.push_str(",\"after\":\"dim\"");
            if let Some(c) = &o.dim_color {
                let _ = write!(out, ",\"dim\":\"{}\"", color(c).replace(['"', '\\'], ""));
            }
        }
        None => {}
    }
    if let Some(id) = &o.trigger_el {
        let _ = write!(
            out,
            ",\"trig\":\"{}\"",
            id.replace(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_'), "")
        );
    }
    if let Some(v) = o.stagger {
        let _ = write!(out, ",\"stagger\":{}", num(v.clamp(0.0, 1.0)));
    }
}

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
pub(super) struct Flow<'a> {
    pub(super) tree: &'a crate::layout::Tree<'a>,
    pub(super) seq: &'a [Vec<u32>],
}

pub(super) fn render_element(out: &mut String, doc: &Presentation, el: &Element, assets: &dyn AssetResolver, seq: &[u32]) {
    render_element_in(out, doc, el, assets, seq, None, None);
}

/// `parent`: 이 요소가 오토 레이아웃 자식이면 부모 프레임의 레이아웃 (위치 대신 flex·grid 항목 CSS).
pub(super) fn render_element_in(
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
        Content::Shape { .. } | Content::Path(_) => "sf-shape",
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
        Content::Code(_) => "sf-code",
        Content::Frame(_) => "sf-frame",
        Content::Zoom(_) => "sf-zoom",
        Content::Cameo(_) => "sf-cameo",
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
            _ => effects::element_fx(fx, &mut fx_attrs, &mut css, &mut classes),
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
    if el.hidden {
        if !css.is_empty() && !css.ends_with(';') {
            css.push(';');
        }
        css.push_str("display:none;");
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
    if el.hidden {
        out.push_str(" aria-hidden=\"true\"");
    }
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
    let extended = |a: &Animation| {
        a.to.is_some()
            || a.color.is_some()
            || a.amount.is_some()
            || !a.sequence.is_as_one()
            || a.bookmark_trigger.is_some()
            || a.sound != TransitionSound::None
            || a.reverse_order
            || a.more != AnimOptions::default()
    };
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
                    let _ = write!(more, ",\"amount\":{}", num(v.clamp(0.0, 4.0)));
                }
                match a.sequence {
                    AnimSequence::AsOne => {}
                    AnimSequence::ByParagraph => more.push_str(",\"seq\":\"paragraph\""),
                    AnimSequence::ByWord => more.push_str(",\"seq\":\"word\""),
                    AnimSequence::ByLetter => more.push_str(",\"seq\":\"letter\""),
                }
                push_anim_options(&mut more, &a.more);
                if a.sound != TransitionSound::None {
                    let _ = write!(more, ",\"sound\":\"{}\"", sound_name(a.sound));
                }
                if a.reverse_order {
                    more.push_str(",\"rev\":true");
                }
                if let Some(bt) = &a.bookmark_trigger {
                    let clean = |s: &str| {
                        s.chars()
                            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
                            .collect::<String>()
                    };
                    let _ = write!(
                        more,
                        ",\"bm\":{{\"m\":\"{}\",\"b\":\"{}\"}}",
                        clean(&bt.media_id),
                        clean(&bt.bookmark_id)
                    );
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
        Content::Text(t) => render_text(out, t, el.placeholder.as_ref().map(|p| p.kind)),
        Content::Shape { shape, adjust, .. } => {
            if !shapes::css_drawn(*shape, adjust) {
                let img = fill_image(doc, el, assets).map(|(_, url, fit)| (url, fit));
                shapes::render_svg(out, el, img.as_ref().map(|(u, f)| (u.as_str(), *f)));
            }
        }
        Content::Path(_) => {
            let img = fill_image(doc, el, assets).map(|(_, url, fit)| (url, fit));
            shapes::render_svg(out, el, img.as_ref().map(|(u, f)| (u.as_str(), *f)));
        }
        Content::Icon {
            name,
            nodes,
            color: c,
            stroke_width,
        } => render_icon(out, nodes, c, *stroke_width, name, !el.interactions.is_empty()),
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
                    let controls = if doc.show.show_media_controls { " controls" } else { "" };
                    let _ = write!(
                        out,
                        "<{tag} data-asset-id=\"{}\" src=\"{}\"{controls} playsinline preload=\"metadata\" data-noadvance",
                        esc_attr(&asset.id),
                        esc_attr(&url),
                    );
                    if media.autoplay || media.start == Some(MediaStart::Auto) {
                        out.push_str(" data-sf-autoplay");
                    }
                    if media.start == Some(MediaStart::InSequence) {
                        out.push_str(" data-sf-start=\"in-sequence\"");
                    }
                    if media.looping {
                        out.push_str(" loop");
                    }
                    if let Some(ms) = media.trim_start_ms {
                        let _ = write!(out, " data-sf-trim-start=\"{ms}\"");
                    }
                    if let Some(ms) = media.trim_end_ms {
                        let _ = write!(out, " data-sf-trim-end=\"{ms}\"");
                    }
                    if let Some(ms) = media.fade_in_ms.filter(|v| *v > 0) {
                        let _ = write!(out, " data-sf-fade-in=\"{ms}\"");
                    }
                    if let Some(ms) = media.fade_out_ms.filter(|v| *v > 0) {
                        let _ = write!(out, " data-sf-fade-out=\"{ms}\"");
                    }
                    if let Some(vol) = media.volume.filter(|v| v.is_finite()) {
                        let _ = write!(out, " data-sf-volume=\"{}\"", num(vol.clamp(0.0, 1.0)));
                    }
                    if media.muted {
                        out.push_str(" muted data-sf-muted");
                    }
                    if media.play_across_slides {
                        out.push_str(" data-sf-across=\"true\"");
                    }
                    if media.hide_while_not_playing {
                        out.push_str(" data-sf-hide-idle=\"true\"");
                    }
                    if media.rewind_after_play {
                        out.push_str(" data-sf-rewind=\"true\"");
                    }
                    if !media.bookmarks.is_empty() {
                        let clean = |s: &str| {
                            s.chars()
                                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
                                .collect::<String>()
                        };
                        let items: Vec<String> = media
                            .bookmarks
                            .iter()
                            .map(|b| format!("{{\"id\":\"{}\",\"t\":{}}}", clean(&b.id), b.time_ms))
                            .collect();
                        let _ = write!(out, " data-sf-bookmarks=\"{}\"", esc_attr(&format!("[{}]", items.join(","))));
                    }
                    let _ = write!(out, " style=\"{style}\"></{tag}>");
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
        Content::Image {
            asset_id,
            alt,
            crop,
            mask,
            decorative,
        } => {
            if let Some((asset, url)) = doc.asset(asset_id).and_then(|a| assets.url(a).map(|u| (a, u))) {
                render_image(out, el, asset, &url, alt, crop, *mask, *decorative);
            }
        }
        Content::Ink {
            view_width,
            view_height,
            strokes,
        } => render_ink(out, *view_width, *view_height, strokes),
        Content::Table(t) => objects::render_table(out, t, &doc.theme),
        Content::Chart(c) => chart::render_chart(out, c, &doc.theme, el.frame.w, el.frame.h),
        Content::Diagram(d) => diagram::render_diagram(out, d, &doc.theme, el.frame.w, el.frame.h),
        Content::Equation(e) => objects::render_equation(out, e),
        Content::Model3d(m) => objects::render_model3d(out, doc, m, assets),
        Content::Code(c) => crate::export::code::render_code(out, c),
        Content::Zoom(z) => render_zoom(out, doc, el, z, assets),
        Content::Cameo(c) => render_cameo(out, el, c),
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

/// 카메오(발표자 카메라 피드): 도형 마스크로 자르고 런타임이 카메라 스트림을 연결한다.
fn render_cameo(out: &mut String, el: &Element, cameo: &CameoContent) {
    let clip = cameo
        .shape
        .map(|k| shapes::clip_path(k, el.frame.w, el.frame.h))
        .filter(|(d, _)| !d.is_empty());
    let clip_css = match &clip {
        Some((d, true)) => format!("clip-path:path(evenodd,'{d}');"),
        Some((d, false)) => format!("clip-path:path('{d}');"),
        None => String::new(),
    };
    let _ = write!(
        out,
        "<div class=\"sf-cameo-box\" data-sf-cameo=\"true\" data-sf-mirror=\"{}\" data-sf-autoplay=\"{}\" style=\"{clip_css}\"><video class=\"sf-cameo-video\" autoplay playsinline muted></video><div class=\"sf-cameo-placeholder\">카메라</div></div>",
        if cameo.mirror { "true" } else { "false" },
        if cameo.autoplay { "true" } else { "false" },
    );
}

/// 그림: 자르기(원본 대비 비율)와 도형 모양 오리기.
#[allow(clippy::too_many_arguments)]
fn render_image(
    out: &mut String,
    el: &Element,
    asset: &Asset,
    url: &str,
    alt: &str,
    crop: &ImageCrop,
    mask: Option<ShapeKind>,
    decorative: bool,
) {
    let f = &el.frame;
    let clip = mask.map(|k| shapes::clip_path(k, f.w, f.h)).filter(|(d, _)| !d.is_empty());
    let clip_css = match &clip {
        Some((d, true)) => format!(";clip-path:path(evenodd,'{d}')"),
        Some((d, false)) => format!(";clip-path:path('{d}')"),
        None => String::new(),
    };
    let filter_css = picture_filter_css(&el.effects);
    let img = |out: &mut String, style: &str| {
        if decorative {
            let _ = write!(
                out,
                "<img alt=\"\" aria-hidden=\"true\" data-asset-id=\"{}\" src=\"{}\" style=\"{style}{filter_css}\">",
                esc_attr(&asset.id),
                esc_attr(url)
            );
        } else {
            let _ = write!(
                out,
                "<img alt=\"{}\" data-asset-id=\"{}\" src=\"{}\" style=\"{style}{filter_css}\">",
                esc_attr(alt),
                esc_attr(&asset.id),
                esc_attr(url)
            );
        }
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

/// 아이콘 SVG 에 허용하는 태그와 속성.
const ICON_TAGS: [&str; 7] = ["path", "circle", "ellipse", "line", "polyline", "polygon", "rect"];
const ICON_ATTRS: [&str; 15] = [
    "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points",
];

fn render_icon(out: &mut String, nodes: &[SvgNode], c: &str, stroke_width: f32, name: &str, interactive: bool) {
    let a11y = if interactive && !name.trim().is_empty() {
        format!(" role=\"img\" aria-label=\"{}\"", esc_attr(name.trim()))
    } else {
        " aria-hidden=\"true\"".into()
    };
    let _ = write!(
        out,
        "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"{}\" stroke-width=\"{}\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:block;width:100%;height:100%\"{a11y}>",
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
pub(super) fn render_footer(out: &mut String, doc: &Presentation, slide: &Slide) {
    let Some(f) = slide.footer.as_ref().or(doc.footer.as_ref()) else {
        return;
    };
    let index = doc.slide_index(&slide.id).unwrap_or(0);
    if (f.hide_on_first && index == 0) || !(f.show_date || f.show_footer || f.show_slide_number) {
        return;
    }
    out.push_str("<footer class=\"sf-footer\">");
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
    out.push_str("</footer>\n");
}

/// 그림 채우기: 텍스트 상자·CSS 도형 뒤에 깔리는 `<img>`. 둥근 모서리는 `border-radius:inherit` 로 같이
/// 잘린다. 뒤따르는 내용은 런타임 CSS 가 위로 올린다. SVG 도형은 SVG 패턴으로 칠한다 (shapes::render_svg).
pub(super) fn render_fill_image(out: &mut String, doc: &Presentation, el: &Element, assets: &dyn AssetResolver) {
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

/// 인터랙션: data-int (JSON). 키보드로도 쓰도록 초점을 받고, 클릭 동작이 있으면 버튼 역할.
/// 클릭이 슬라이드 넘김으로 새지 않게 data-noadvance.
pub(super) fn push_interactions(out: &mut String, el: &Element) {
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
        if let Some(label) = interaction_label(el, &list) {
            let _ = write!(out, " aria-label=\"{}\"", esc_attr(&label));
        }
    }
}

fn interaction_label(el: &Element, list: &[&Interaction]) -> Option<String> {
    if let Content::Text(t) = &el.content
        && t.paragraphs.iter().any(|p| p.runs.iter().any(|r| !r.text.trim().is_empty()))
    {
        return None;
    }
    if let Content::Image {
        alt, decorative: false, ..
    } = &el.content
        && !alt.trim().is_empty()
    {
        return Some(alt.trim().to_string());
    }
    if let Content::Icon { name, .. } = &el.content
        && !name.trim().is_empty()
    {
        return Some(name.trim().to_string());
    }
    let click = list.iter().find(|i| i.trigger == InteractionTrigger::Click)?;
    let desc = match &click.action {
        InteractionAction::NextSlide => "다음 슬라이드",
        InteractionAction::PrevSlide => "이전 슬라이드",
        InteractionAction::GoToSlide { .. } => "슬라이드 이동",
        InteractionAction::OpenLink { .. } => "링크 열기",
        InteractionAction::Show { .. } | InteractionAction::Hide { .. } | InteractionAction::Toggle { .. } => "표시 전환",
        InteractionAction::Play { .. } => "애니메이션 재생",
        InteractionAction::Script { name } => name.as_str(),
    };
    Some(desc.to_string())
}

// ---------- 메모 ----------

pub(crate) fn without_memos(doc: &Presentation) -> Presentation {
    let mut d = doc.clone();
    d.slides.iter_mut().for_each(|s| s.memos.clear());
    d
}

/// 메모를 `<section>` 맨 앞에 HTML 주석으로. 화면에는 그려지지 않고 소스에서만 보인다.
pub(super) fn render_memos(out: &mut String, memos: &[Memo]) {
    for m in memos {
        let mut head = format!("sf-memo {}", m.id);
        if let Some(a) = m.author.as_deref().filter(|a| !a.is_empty()) {
            let _ = write!(head, " | {a}");
        }
        if let Some(t) = m.created_at.as_deref().filter(|t| !t.is_empty()) {
            let _ = write!(head, " | {t}");
        }
        if let Some(eid) = m.element_id.as_deref().filter(|eid| !eid.is_empty()) {
            let _ = write!(head, " | el:{eid}");
        }
        if m.resolved {
            head.push_str(" | [해결됨]");
        }
        let mut body = m.text.clone();
        for r in &m.replies {
            let who = r.author.as_deref().filter(|a| !a.is_empty()).unwrap_or("익명");
            let when = r
                .created_at
                .as_deref()
                .filter(|t| !t.is_empty())
                .map(|t| format!(" ({t})"))
                .unwrap_or_default();
            let _ = write!(body, "\n> {who}{when}: {}", r.text);
        }
        let _ = writeln!(out, "<!-- {}\n{} -->", comment_safe(&head), comment_safe(&body));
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
