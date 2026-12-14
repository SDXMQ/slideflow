//! 표·차트·다이어그램·수식·3D 모델 마크업. 에디터 캔버스와 내보낸 HTML 이 같이 쓴다.
//!
//! 런타임 JS 없이 그려지는 정적 마크업이 원칙이다 (3D 모델만 런타임 모듈이 살아 움직이게 한다).

use std::fmt::Write as _;

use super::html::{AssetResolver, color, esc_attr, esc_text, num};
use crate::model::*;

/// 테마 강조색 (없으면 파랑).
pub(crate) fn theme_accent(theme: &Theme) -> String {
    theme.colors.get(1).cloned().unwrap_or_else(|| "#2563eb".into())
}

fn align_css(a: TextAlign) -> &'static str {
    match a {
        TextAlign::Left => "left",
        TextAlign::Center => "center",
        TextAlign::Right => "right",
        TextAlign::Justify => "justify",
    }
}

/// 줄바꿈을 `<br>` 로 바꾼 이스케이프 텍스트.
pub(crate) fn text_lines(s: &str) -> String {
    s.split('\n').map(esc_text).collect::<Vec<_>>().join("<br>")
}

// ---------- 표 ----------

pub(crate) fn render_table(out: &mut String, t: &TableContent, theme: &Theme) {
    let accent = color(t.accent.as_deref().unwrap_or(&theme_accent(theme)));
    // 칸 배경이 밝으므로 기본 글자색은 테마와 상관없이 어두운 색
    let text = color(t.text_color.as_deref().unwrap_or("#1f2937"));
    let border = color(t.border_color.as_deref().unwrap_or("rgba(0,0,0,0.16)"));
    let col_sum: f32 = t.columns.iter().sum::<f32>().max(f32::EPSILON);
    let row_sum: f32 = t.rows.iter().map(|r| r.height).sum::<f32>().max(f32::EPSILON);
    let _ = write!(
        out,
        "<table class=\"sf-table-grid\" style=\"width:100%;height:100%;table-layout:fixed;border-collapse:collapse;font-size:{}px;color:{text};--sf-table-accent:{accent};--sf-table-border:{border}\"><colgroup>",
        num(t.font_size)
    );
    for w in &t.columns {
        let _ = write!(out, "<col style=\"width:{}%\">", num(w / col_sum * 100.0));
    }
    out.push_str("</colgroup>");
    let owner = t.covering();
    let render_row = |out: &mut String, ri: usize, row: &TableRow, header: bool| {
        let _ = write!(out, "<tr style=\"height:{}%\">", num(row.height / row_sum * 100.0));
        for (ci, cell) in row.cells.iter().enumerate() {
            if owner[ri][ci] != (ri, ci) {
                continue; // 병합으로 가려진 칸
            }
            let (cs, rs) = covered_span(&owner, ri, ci);
            let is_row_hdr = !header && t.first_column && ci == 0;
            let tag = if header || is_row_hdr { "th" } else { "td" };
            let mut css = format!("text-align:{};", align_css(cell.align));
            let banded = t.banded_rows && !header && (ri - usize::from(t.header_row)).is_multiple_of(2);
            match (&cell.fill, header, banded) {
                (Some(f), _, _) => {
                    let _ = write!(css, "background:{};", color(f));
                }
                (None, true, _) => css.push_str("background:var(--sf-table-accent);color:#fff;"),
                (None, false, true) => css.push_str("background:color-mix(in srgb,var(--sf-table-accent) 20%,#fff);"),
                (None, false, false) => css.push_str("background:color-mix(in srgb,var(--sf-table-accent) 6%,#fff);"),
            }
            if let Some(c) = &cell.color {
                let _ = write!(css, "color:{};", color(c));
            }
            if cell.bold || header || is_row_hdr {
                css.push_str("font-weight:700;");
            } else {
                css.push_str("font-weight:400;");
            }
            if cell.italic {
                css.push_str("font-style:italic;");
            }
            let scope = if header {
                " scope=\"col\""
            } else if is_row_hdr {
                " scope=\"row\""
            } else {
                ""
            };
            let mut span = String::new();
            if cs > 1 {
                let _ = write!(span, " colspan=\"{cs}\"");
            }
            if rs > 1 {
                let _ = write!(span, " rowspan=\"{rs}\"");
            }
            let _ = write!(
                out,
                "<{tag} data-cell=\"{ri},{ci}\"{span}{scope} style=\"{css}\">{}</{tag}>",
                text_lines(&cell.text)
            );
        }
        out.push_str("</tr>");
    };
    // row 0 이 아래 행과 세로 병합된 경우 HTML5 에서 thead/tbody 경계를 넘으면 rowspan 이 끊기므로 tbody 로 묶는다.
    let split_thead = t.header_row
        && !t.rows.is_empty()
        && !(0..t.rows[0].cells.len()).any(|ci| owner[0][ci] == (0, ci) && covered_span(&owner, 0, ci).1 > 1);
    let body_start = if split_thead {
        out.push_str("<thead>");
        render_row(out, 0, &t.rows[0], true);
        out.push_str("</thead>");
        1
    } else {
        0
    };
    if body_start < t.rows.len() {
        out.push_str("<tbody>");
        for (offset, row) in t.rows[body_start..].iter().enumerate() {
            let ri = body_start + offset;
            render_row(out, ri, row, t.header_row && ri == 0);
        }
        out.push_str("</tbody>");
    }
    out.push_str("</table>");
}

/// [`TableContent::covering`] 결과에서 (r, c) 칸이 실제로 차지하는 (열 수, 행 수).
fn covered_span(owner: &[Vec<(usize, usize)>], r: usize, c: usize) -> (usize, usize) {
    let cs = owner[r][c..].iter().take_while(|o| **o == (r, c)).count().max(1);
    let rs = owner[r..].iter().take_while(|row| row[c] == (r, c)).count().max(1);
    (cs, rs)
}

/// 수식: 브라우저가 그리는 MathML. 런타임 JS 없음.
pub(crate) fn render_equation(out: &mut String, e: &EquationContent) {
    let justify = match e.align {
        TextAlign::Left => "flex-start",
        TextAlign::Right => "flex-end",
        _ => "center",
    };
    let _ = write!(
        out,
        "<div class=\"sf-eq\" style=\"justify-content:{justify};font-size:{}px;color:{}\">{}</div>",
        num(e.font_size),
        color(e.color.as_deref().unwrap_or("#111827")),
        crate::latex::to_mathml(&e.latex)
    );
}

/// 3D 모델 자리: 정지 그림과 보기 설정. 모델 바이트는 덱 끝에 한 번만 싣는다 ([`push_model_sources`]).
/// 런타임 모듈(model3d)이 이 자리에 캔버스를 얹어 그린다. 모듈이 없거나 못 그리면 정지 그림이 남는다.
pub(crate) fn render_model3d(out: &mut String, doc: &Presentation, m: &Model3dContent, assets: &dyn AssetResolver) {
    let _ = write!(
        out,
        "<div class=\"sf-model3d\" data-model=\"{}\" data-yaw=\"{}\" data-pitch=\"{}\" data-zoom=\"{}\" data-spin=\"{}\" data-interactive=\"{}\"",
        esc_attr(&m.asset_id),
        num(m.yaw),
        num(m.pitch),
        num(m.zoom),
        num(if m.auto_rotate { m.rotate_speed } else { 0.0 }),
        m.interactive
    );
    if let Some(c) = &m.color {
        let _ = write!(out, " data-color=\"{}\"", esc_attr(&color(c)));
    }
    out.push('>');
    let poster = m
        .poster_asset_id
        .as_deref()
        .and_then(|id| doc.asset(id))
        .and_then(|a| assets.url(a).map(|u| (a, u)));
    if let Some((asset, url)) = poster {
        let _ = write!(
            out,
            "<img class=\"sf-model-poster\" alt=\"3D 모델\" data-asset-id=\"{}\" src=\"{}\">",
            esc_attr(&asset.id),
            esc_attr(&url)
        );
    }
    out.push_str("</div>");
}

/// 덱이 쓰는 3D 모델 바이트 (모델마다 한 번). 슬라이드 캔버스 조각에는 넣지 않아 편집이 가볍다.
pub(crate) fn push_model_sources(out: &mut String, doc: &Presentation, assets: &dyn AssetResolver) {
    let mut seen: Vec<&str> = vec![];
    let mut buf = String::new();
    for el in doc.all_slides().flat_map(|s| &s.elements) {
        let Content::Model3d(m) = &el.content else { continue };
        if seen.contains(&m.asset_id.as_str()) {
            continue;
        }
        seen.push(&m.asset_id);
        let Some(asset) = doc.asset(&m.asset_id) else { continue };
        let Some(url) = assets.url(asset) else { continue };
        let _ = write!(
            buf,
            "<source class=\"sf-model-src\" data-asset-id=\"{}\" type=\"{}\" src=\"{}\">",
            esc_attr(&asset.id),
            esc_attr(&asset.mime),
            esc_attr(&url)
        );
    }
    if !buf.is_empty() {
        let _ = writeln!(out, "<div class=\"sf-model-store\" hidden>{buf}</div>");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_markup_has_cells_and_header() {
        let mut t = TableContent::new(3, 2);
        t.rows[0].cells[0].text = "이름".into();
        t.rows[1].cells[1].text = "a<b\n둘째 줄".into();
        let mut out = String::new();
        render_table(&mut out, &t, &Theme::default());
        assert!(out.contains("<th data-cell=\"0,0\""));
        assert!(out.contains(">이름</th>"));
        assert!(out.contains("a&lt;b<br>둘째 줄"));
        assert_eq!(out.matches("<col ").count(), 2);
        assert_eq!(out.matches("<tr ").count(), 3);
        assert!(TableContent::new(0, 2).validate().is_err());
    }
}
