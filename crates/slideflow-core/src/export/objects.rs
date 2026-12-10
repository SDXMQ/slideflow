//! 표·차트·다이어그램·수식·3D 모델 마크업. 에디터 캔버스와 내보낸 HTML 이 같이 쓴다.
//!
//! 런타임 JS 없이 그려지는 정적 마크업이 원칙이다 (3D 모델만 런타임 모듈이 살아 움직이게 한다).

use std::fmt::Write as _;

use super::html::{color, esc_text, num};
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
    out.push_str("</colgroup><tbody>");
    for (ri, row) in t.rows.iter().enumerate() {
        let header = t.header_row && ri == 0;
        let _ = write!(out, "<tr style=\"height:{}%\">", num(row.height / row_sum * 100.0));
        for (ci, cell) in row.cells.iter().enumerate() {
            let tag = if header { "th" } else { "td" };
            let mut css = format!("text-align:{};", align_css(cell.align));
            let banded = t.banded_rows && !header && (ri - usize::from(t.header_row)) % 2 == 0;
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
            if cell.bold || header || (t.first_column && ci == 0) {
                css.push_str("font-weight:700;");
            } else {
                css.push_str("font-weight:400;");
            }
            if cell.italic {
                css.push_str("font-style:italic;");
            }
            let _ = write!(
                out,
                "<{tag} data-cell=\"{ri},{ci}\" style=\"{css}\">{}</{tag}>",
                text_lines(&cell.text)
            );
        }
        out.push_str("</tr>");
    }
    out.push_str("</tbody></table>");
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
