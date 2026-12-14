//! 텍스트 상자·목록·문단·런 HTML 생성.

use std::fmt::Write as _;

use crate::model::*;

use super::css::{align_css, color, css_font_name, esc_attr, esc_text, num, safe_link};

pub(super) fn render_text(out: &mut String, t: &TextContent, placeholder: Option<PlaceholderKind>) {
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
    match t.direction {
        TextDirection::Horizontal => {}
        TextDirection::Vertical => out.push_str(";writing-mode:vertical-rl;text-orientation:upright"),
        TextDirection::Rotate90 => out.push_str(";writing-mode:vertical-rl;text-orientation:mixed"),
        TextDirection::Rotate270 => out.push_str(";writing-mode:vertical-lr;transform:rotate(180deg)"),
    }
    out.push_str("\">");
    let cols = t.columns.unwrap_or(1);
    if cols >= 2 {
        let gap = t.column_gap.filter(|v| v.is_finite()).unwrap_or(24.0).clamp(0.0, 500.0);
        let _ = write!(
            out,
            "<div class=\"sf-text-cols\" style=\"column-count:{cols};column-gap:{}px;width:100%\">",
            num(gap)
        );
    }
    // 열린 목록들 (바깥부터). 각 목록의 마지막 <li> 는 아직 닫지 않았다 (안쪽 목록이 그 안에 들어간다).
    let mut open: Vec<ListKind> = vec![];
    let mut heading_emitted = false;
    for p in &t.paragraphs {
        let block_tag = match p.list {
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
                "li"
            }
            None => {
                while let Some(k) = open.pop() {
                    close_list(out, Some(k));
                }
                let tag = if !heading_emitted && placeholder == Some(PlaceholderKind::Title) {
                    heading_emitted = true;
                    "h1"
                } else if !heading_emitted && placeholder == Some(PlaceholderKind::Subtitle) {
                    heading_emitted = true;
                    "h2"
                } else {
                    "p"
                };
                let _ = write!(out, "<{tag}");
                tag
            }
        };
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
            let _ = write!(out, "</{block_tag}>");
        }
    }
    while let Some(k) = open.pop() {
        close_list(out, Some(k));
    }
    if cols >= 2 {
        out.push_str("</div>");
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
