//! 반응형 중단점 (프론트엔드 모드): 태블릿·모바일 화면에서 스테이지 크기를 바꾸고 요소마다 위치·크기·숨기기·CSS 를 재정의한다.
//!
//! - 에디터 미리보기: 슬라이드 조각 뒤에 `.sf-bp-태블릿 …` 으로 범위를 좁힌 `<style>` 을 붙인다 ([`scoped_css`]).
//!   캔버스가 미리보기 중인 중단점의 클래스를 붙이면 적용된다.
//! - 내보내기: 같은 규칙을 `@media (max-width: …px)` 로 ([`media_css`]). 런타임은 덱의 `data-breakpoints` 를 보고
//!   같은 조건에서 스테이지 크기를 바꾼다.
//! - 재정의는 큰 중단점부터 차례로 덮는다: 모바일 화면은 태블릿 재정의 위에 모바일 재정의.

use std::fmt::Write;

use crate::model::{Breakpoint, BreakpointKind, Element, Frame, Presentation, ResponsiveStyle};

pub const MAX_WIDTH_RANGE: std::ops::RangeInclusive<u32> = 200..=4000;
pub const STAGE_RANGE: std::ops::RangeInclusive<f32> = 100.0..=10_000.0;

/// 기본 중단점 (켤 때 쓰는 값)
pub fn default_breakpoint(kind: BreakpointKind) -> Breakpoint {
    match kind {
        BreakpointKind::Tablet => Breakpoint {
            kind,
            max_width: 1024,
            width: 768.0,
            height: 1024.0,
        },
        BreakpointKind::Mobile => Breakpoint {
            kind,
            max_width: 640,
            width: 390.0,
            height: 844.0,
        },
    }
}

/// 중단점 목록 검사: 종류마다 하나, 태블릿이 모바일보다 넓게. 태블릿 → 모바일 순으로 정렬해 돌려준다.
pub fn validate_breakpoints(mut bps: Vec<Breakpoint>) -> crate::Result<Vec<Breakpoint>> {
    use crate::Error;
    bps.sort_by_key(|b| b.kind);
    if bps.windows(2).any(|w| w[0].kind == w[1].kind) {
        return Err(Error::Invalid("중단점은 종류마다 하나만 둘 수 있어요".into()));
    }
    for b in &bps {
        if !MAX_WIDTH_RANGE.contains(&b.max_width) {
            return Err(Error::Invalid(format!(
                "화면 너비 조건은 {}~{}px 사이여야 해요",
                MAX_WIDTH_RANGE.start(),
                MAX_WIDTH_RANGE.end()
            )));
        }
        if ![b.width, b.height].iter().all(|v| v.is_finite() && STAGE_RANGE.contains(v)) {
            return Err(Error::Invalid(format!(
                "화면 크기는 {}~{}px 사이여야 해요",
                STAGE_RANGE.start(),
                STAGE_RANGE.end()
            )));
        }
    }
    if let [t, m] = bps.as_slice()
        && t.max_width <= m.max_width
    {
        return Err(Error::Invalid("태블릿 화면 너비 조건이 모바일보다 커야 해요".into()));
    }
    Ok(bps)
}

/// 요소 재정의 검사: 중단점마다 하나, 빈 것은 뺀다, CSS 다듬기
pub fn validate_responsive(mut list: Vec<ResponsiveStyle>) -> crate::Result<Vec<ResponsiveStyle>> {
    use crate::Error;
    list.retain(|r| !r.is_empty());
    list.sort_by_key(|r| r.breakpoint);
    if list.windows(2).any(|w| w[0].breakpoint == w[1].breakpoint) {
        return Err(Error::Invalid("중단점마다 재정의는 하나예요".into()));
    }
    for r in &mut list {
        if r.css.len() > crate::model::ELEMENT_CSS_MAX {
            return Err(Error::Invalid("중단점 CSS 가 너무 깁니다".into()));
        }
        r.css = r.css.trim().to_string();
        if let Some(f) = &r.frame
            && ![f.x, f.y, f.w, f.h, f.rotation].iter().all(|v| v.is_finite())
        {
            return Err(Error::Invalid("위치·크기 값이 잘못됐어요".into()));
        }
    }
    Ok(list)
}

/// 문서 중단점 (태블릿 → 모바일 순)
pub fn breakpoints(doc: &Presentation) -> impl Iterator<Item = &Breakpoint> {
    doc.breakpoints.iter()
}

/// 이 중단점에서 보이는 요소 위치·크기 (재정의 없으면 큰 중단점 → 데스크톱 값)
pub fn effective_frame(doc: &Presentation, el: &Element, kind: BreakpointKind) -> Frame {
    let mut f = el.frame;
    for b in breakpoints(doc).filter(|b| b.kind <= kind) {
        if let Some(fr) = el.web.responsive.iter().find(|r| r.breakpoint == b.kind).and_then(|r| r.frame) {
            f = fr;
        }
    }
    f
}

/// 런타임용 `data-breakpoints` 값 (JSON). 중단점이 없으면 None
pub fn data_attr(doc: &Presentation) -> Option<String> {
    if doc.breakpoints.is_empty() {
        return None;
    }
    let items: Vec<String> = breakpoints(doc)
        .map(|b| {
            format!(
                "{{\"name\":\"{}\",\"max\":{},\"w\":{},\"h\":{}}}",
                b.kind.as_str(),
                b.max_width,
                crate::export::html::num(b.width),
                crate::export::html::num(b.height)
            )
        })
        .collect();
    Some(format!("[{}]", items.join(",")))
}

/// 선언마다 `!important` (인라인 style 과 기본 규칙을 덮도록). 규칙을 깨는 문자는 뺀다.
pub(crate) fn important(decls: &str) -> String {
    let mut out = String::new();
    for d in decls.split(';').map(str::trim).filter(|d| !d.is_empty() && d.contains(':')) {
        if d.contains(['{', '}', '<', '>', '@']) {
            continue;
        }
        out.push_str(d);
        if !d.to_ascii_lowercase().replace(' ', "").ends_with("!important") {
            out.push_str(" !important");
        }
        out.push(';');
    }
    out
}

/// 요소 하나의 재정의 선언
fn declarations(el: &Element, r: &ResponsiveStyle, flow: bool) -> String {
    use crate::export::html::num;
    let mut s = String::new();
    if let Some(f) = &r.frame {
        if flow {
            // 오토 레이아웃 자식: 위치는 부모가 정하므로 크기만
            let _ = write!(s, "width:{}px;height:{}px;", num(f.w), num(f.h));
        } else {
            let _ = write!(
                s,
                "left:{}px;top:{}px;width:{}px;height:{}px;",
                num(f.x),
                num(f.y),
                num(f.w),
                num(f.h)
            );
            s.push_str(&if f.rotation != 0.0 {
                format!("transform:rotate({}deg);", num(f.rotation))
            } else if el.frame.rotation != 0.0 {
                "transform:none;".to_string()
            } else {
                String::new()
            });
        }
    }
    if r.hidden {
        s.push_str("display:none;");
    }
    s.push_str(&r.css);
    important(&s)
}

/// 한 중단점의 규칙들 (`선택자 앞` + 요소 선택자 { … })
fn rules(slides: &[&crate::model::Slide], kind: BreakpointKind, prefix: &str, out: &mut String) {
    for slide in slides {
        let tree = crate::layout::Tree::new(slide);
        for (i, el) in slide.elements.iter().enumerate() {
            let Some(r) = el.web.responsive.iter().find(|r| r.breakpoint == kind) else {
                continue;
            };
            let decls = declarations(el, r, tree.is_flow_child(i));
            if decls.is_empty() {
                continue;
            }
            let _ = writeln!(out, "{prefix}.sf-el[data-el-id=\"{}\"]{{{decls}}}", css_attr(&el.id));
        }
    }
}

pub(crate) fn css_attr(id: &str) -> String {
    id.chars().filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_')).collect()
}

/// 에디터 미리보기용: `.sf-bp-mobile` 같은 조상 클래스로 범위를 좁힌 규칙 (슬라이드 하나)
pub fn scoped_css(doc: &Presentation, slide: &crate::model::Slide) -> String {
    let mut out = String::new();
    for b in breakpoints(doc) {
        rules(&[slide], b.kind, &format!(".sf-bp-{} ", b.kind.as_str()), &mut out);
    }
    crate::export::html::escape_style_close(&out)
}

/// 내보내기용: `@media (max-width: …px)` 규칙 (모든 슬라이드)
pub fn media_css(doc: &Presentation) -> String {
    let slides: Vec<_> = doc.slides.iter().collect();
    let mut out = String::new();
    for b in breakpoints(doc) {
        let mut body = String::new();
        rules(&slides, b.kind, "", &mut body);
        if !body.is_empty() {
            let _ = write!(out, "@media (max-width:{}px){{\n{body}}}\n", b.max_width);
        }
    }
    crate::export::html::escape_style_close(&out)
}
