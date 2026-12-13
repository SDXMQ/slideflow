//! 디자인 토큰 (색·글꼴·간격 변수).
//!
//! - 색·글꼴: 요소의 색·글꼴 값에 `var(--이름)` 을 그대로 쓴다. 슬라이드 `<section>` 에 변수 값을 넣어
//!   편집 화면·썸네일·내보내기가 모두 같은 값으로 그린다 ([`slide_css`]). zip 내보내기는 `:root` 로 모은다.
//! - 간격: 오토 레이아웃의 간격·여백에 토큰 이름을 연결한다 (`AutoLayout::tokens`).
//!   계산은 숫자로 하므로 토큰 값이 바뀌면 [`resolve`] 가 숫자를 맞춘다. 내보낼 때는 `var(--이름)`.
//! - 토큰을 지우면 그 토큰을 쓰던 곳은 마지막 값으로 바뀌고, 이름을 바꾸면 따라 바뀐다 ([`rewrite`]).

use std::collections::HashMap;
use std::fmt::Write;

use crate::command::Command;
use crate::model::{Content, DesignToken, Element, Id, Presentation, TokenKind, is_web_name};

pub const MAX_TOKENS: usize = 200;
pub const SPACING_MAX: f32 = 10_000.0;

/// 이름·값 검사와 다듬기 (같은 이름 금지, `sf-` 는 SlideFlow 몫)
pub fn validate(tokens: Vec<DesignToken>) -> crate::Result<Vec<DesignToken>> {
    use crate::Error;
    if tokens.len() > MAX_TOKENS {
        return Err(Error::Invalid(format!("토큰은 {MAX_TOKENS}개까지 만들 수 있어요")));
    }
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(tokens.len());
    for mut t in tokens {
        t.name = t.name.trim().to_string();
        t.value = t.value.trim().to_string();
        if !is_web_name(&t.name) || t.name.starts_with("sf-") {
            return Err(Error::Invalid(format!(
                "토큰 이름은 영문자로 시작하고 영문·숫자·-·_ 만 쓸 수 있어요 (sf- 로 시작하는 이름 제외): {}",
                t.name
            )));
        }
        if !seen.insert(t.name.clone()) {
            return Err(Error::Invalid(format!("같은 이름의 토큰이 있어요: {}", t.name)));
        }
        match t.kind {
            TokenKind::Color => {
                if t.value.contains("var(") || crate::export::html::color(&t.value) == "transparent" && t.value != "transparent" {
                    return Err(Error::Invalid(format!("색 값이 올바르지 않아요: {}", t.value)));
                }
            }
            TokenKind::Font => {
                let ok = !t.value.is_empty()
                    && t.value.chars().count() <= 64
                    && t.value.chars().all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'));
                if !ok {
                    return Err(Error::Invalid(format!("글꼴 이름이 올바르지 않아요: {}", t.value)));
                }
            }
            TokenKind::Spacing => match t.value.parse::<f32>() {
                Ok(v) if v.is_finite() && (0.0..=SPACING_MAX).contains(&v) => t.value = crate::export::html::num(v),
                _ => return Err(Error::Invalid(format!("간격은 0~{SPACING_MAX} 사이 숫자여야 해요: {}", t.value))),
            },
        }
        out.push(t);
    }
    Ok(out)
}

/// 토큰 하나의 CSS 값
/// (파일을 손으로 고쳤어도 CSS 를 깨지 않게 다시 거른다)
pub fn css_value(t: &DesignToken) -> String {
    use crate::export::html::{color, num};
    match t.kind {
        TokenKind::Color if !t.value.contains("var(") => color(&t.value),
        TokenKind::Color => "transparent".into(),
        TokenKind::Font => {
            let clean: String = t
                .value
                .chars()
                .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'))
                .collect();
            format!("'{clean}'")
        }
        TokenKind::Spacing => format!("{}px", num(t.value.parse::<f32>().unwrap_or(0.0).clamp(0.0, SPACING_MAX))),
    }
}

/// `--이름:값;` 선언들 (슬라이드 style 끝, zip 의 `:root`)
pub fn slide_css(doc: &Presentation) -> String {
    let mut s = String::new();
    for t in doc.tokens.iter().filter(|t| is_web_name(&t.name)) {
        let _ = write!(s, "--{}:{};", t.name, css_value(t));
    }
    s
}

/// 간격 토큰 값
pub fn spacing(doc: &Presentation, name: &str) -> Option<f32> {
    doc.tokens
        .iter()
        .find(|t| t.kind == TokenKind::Spacing && t.name == name)
        .and_then(|t| t.value.parse().ok())
}

/// `var(--이름)` 이면 이름
pub fn var_name(s: &str) -> Option<&str> {
    let name = s.strip_prefix("var(--")?.strip_suffix(')')?;
    is_web_name(name).then_some(name)
}

/// SVG 속성(fill·stroke·stop-color)은 CSS 변수를 못 읽으므로 토큰 값으로 바꾼다.
pub fn resolve_svg_attrs(doc: &Presentation, html: &str) -> String {
    if doc.tokens.is_empty() || !html.contains("=\"var(--") {
        return html.to_string();
    }
    let values: HashMap<&str, String> = doc
        .tokens
        .iter()
        .filter(|t| t.kind == TokenKind::Color)
        .map(|t| (t.name.as_str(), css_value(t)))
        .collect();
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(i) = rest.find("=\"var(--") {
        let (head, tail) = rest.split_at(i);
        let attr_ok = ["fill", "stroke", "stop-color", "flood-color"]
            .iter()
            .any(|a| head.ends_with(&format!(" {a}")));
        let end = tail[2..].find('"').map(|e| e + 2);
        out.push_str(head);
        match (attr_ok, end) {
            (true, Some(e)) => {
                let val = &tail[2..e];
                let resolved = var_name(val)
                    .and_then(|n| values.get(n))
                    .cloned()
                    .unwrap_or_else(|| val.to_string());
                out.push_str("=\"");
                out.push_str(&resolved);
                out.push('"');
                rest = &tail[e + 1..];
            }
            _ => {
                out.push_str(&tail[..2]);
                rest = &tail[2..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// 간격 토큰에 연결한 오토 레이아웃 숫자를 토큰 값에 맞추는 커맨드들 (Editor 가 커맨드마다 부른다)
pub fn resolve(doc: &Presentation) -> Vec<Command> {
    if doc.tokens.is_empty() {
        return vec![];
    }
    let mut cmds = vec![];
    for el in doc.all_slides().flat_map(|s| s.elements.iter()) {
        let Content::Frame(fc) = &el.content else { continue };
        let t = &fc.layout.tokens;
        if t.is_empty() {
            continue;
        }
        let mut next = fc.clone();
        if let Some(v) = spacing(doc, &t.gap) {
            next.layout.gap = v;
        }
        if let Some(v) = spacing(doc, &t.cross_gap) {
            next.layout.cross_gap = v;
        }
        if let Some(v) = spacing(doc, &t.padding) {
            next.layout.padding = [v; 4];
        }
        if next != *fc {
            cmds.push(Command::SetContent {
                element_id: el.id.clone(),
                content: Content::Frame(next),
            });
        }
    }
    cmds
}

/// 지운 토큰·이름 바꾼 토큰을 쓰던 요소를 고친다.
/// `map`: 옛 이름 → (새 이름이면 Some(이름), 지웠으면 None) 과 옛 값.
/// 반환: 바뀌기 전 요소들 (되돌리기용)
pub fn rewrite(doc: &mut Presentation, map: &HashMap<String, (Option<String>, String)>) -> Vec<Element> {
    if map.is_empty() {
        return vec![];
    }
    let mut before = vec![];
    let slides: Vec<usize> = (0..doc.all_slides().count()).collect();
    for si in slides {
        let slide = doc.slide_at_mut(si);
        for el in &mut slide.elements {
            let orig = el.clone();
            let mut changed = false;
            if let Ok(mut v) = serde_json::to_value(&*el)
                && replace_vars(&mut v, map)
                && let Ok(e) = serde_json::from_value::<Element>(v)
            {
                *el = e;
                changed = true;
            }
            if let Content::Frame(fc) = &mut el.content {
                let t = &mut fc.layout.tokens;
                for slot in [&mut t.gap, &mut t.cross_gap, &mut t.padding] {
                    if let Some((new, _)) = map.get(slot.as_str()) {
                        *slot = new.clone().unwrap_or_default();
                        changed = true;
                    }
                }
            }
            if changed && *el != orig {
                before.push(orig);
            }
        }
    }
    before
}

fn replace_vars(v: &mut serde_json::Value, map: &HashMap<String, (Option<String>, String)>) -> bool {
    use serde_json::Value;
    match v {
        Value::String(s) => {
            let Some((new, old_value)) = var_name(s).and_then(|n| map.get(n)) else {
                return false;
            };
            *s = match new {
                Some(n) => format!("var(--{n})"),
                None => old_value.clone(),
            };
            true
        }
        // 모든 원소·필드를 끝까지 방문해야 하므로 단락 평가(.any) 대신 비단락 루프를 쓴다.
        Value::Array(a) => {
            let mut hit = false;
            for x in a {
                hit |= replace_vars(x, map);
            }
            hit
        }
        Value::Object(o) => {
            let mut hit = false;
            for x in o.values_mut() {
                hit |= replace_vars(x, map);
            }
            hit
        }
        _ => false,
    }
}

/// 요소를 id 로 찾아 통째로 바꾼다. 반환: 바꾸기 전 요소들
pub fn replace_elements(doc: &mut Presentation, elements: Vec<Element>) -> crate::Result<Vec<Element>> {
    let mut old = vec![];
    for el in elements {
        let id: Id = el.id.clone();
        let cur = doc.element_mut(&id).ok_or(crate::Error::NotFound(id))?;
        old.push(std::mem::replace(cur, el));
    }
    Ok(old)
}

/// 글꼴 토큰 값 (쓰는 글꼴로 친다: 웹폰트·내장 글꼴 고르기)
pub fn font_families(doc: &Presentation) -> impl Iterator<Item = String> + '_ {
    doc.tokens.iter().filter(|t| t.kind == TokenKind::Font).map(|t| t.value.clone())
}

/// 없는 간격 토큰에 연결했으면 연결을 끊는다
pub fn sanitize_layout(doc: &Presentation, t: &mut crate::model::LayoutTokens) {
    for slot in [&mut t.gap, &mut t.cross_gap, &mut t.padding] {
        if !slot.is_empty() && spacing(doc, slot).is_none() {
            slot.clear();
        }
    }
}
