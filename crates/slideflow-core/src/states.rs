//! 프론트엔드 모드: 요소 상태 스타일 (마우스 올림·누름).
//!
//! `WebProps::hover_css`·`active_css` 를 `:hover`(·`:focus-visible`)·`:active` 규칙으로 만든다.
//! 인라인 style 과 기본 규칙을 덮도록 선언마다 `!important` 를 붙인다 (responsive.rs 와 같은 방식).
//! 편집 화면은 개체 위에 선택 상자가 덮여 `:hover` 가 걸리지 않으므로, 요소 속성 창이 미리보기를 따로 그린다.

use std::fmt::Write as _;

use crate::model::{Element, Presentation};
use crate::responsive::{css_attr, important};

/// 요소 하나의 상태 규칙 (없으면 빈 문자열)
pub fn element_css(el: &Element) -> String {
    let id = css_attr(&el.id);
    let sel = format!(".sf-el[data-el-id=\"{id}\"]");
    let mut out = String::new();
    let hover = important(&el.web.hover_css);
    if !hover.is_empty() {
        let _ = writeln!(out, "{sel}:hover,{sel}:focus-visible{{{hover}}}");
    }
    let active = important(&el.web.active_css);
    if !active.is_empty() {
        let _ = writeln!(out, "{sel}:active{{{active}}}");
    }
    out
}

/// 문서 전체의 상태 규칙. 슬라이드 쇼·내보낸 HTML 에 `<style data-sf-states>` 로, zip 에는 css/style.css 로 들어간다.
pub fn css(doc: &Presentation) -> String {
    let mut out = String::new();
    for el in doc.slides.iter().flat_map(|s| &s.elements) {
        out.push_str(&element_css(el));
    }
    crate::export::html::escape_style_close(&out)
}
