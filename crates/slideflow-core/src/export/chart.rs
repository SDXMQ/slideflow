//! 차트 → 정적 SVG. 좌표는 요소 크기(px) 그대로 쓴다 (viewBox = 0 0 w h).
//!
//! 등장 효과는 클래스만 붙이고 runtime CSS 가 `.sf-current` 슬라이드에서 재생한다.

use std::fmt::Write as _;

use super::html::{color, esc_attr, esc_text, num};
use super::objects::theme_accent;
use crate::model::*;

const FALLBACK: [&str; 10] = [
    "#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#64748b",
];

/// 계열/조각 색 목록: 테마 강조색들 다음 기본 팔레트 (중복 제외).
fn palette(theme: &Theme) -> Vec<String> {
    let mut out: Vec<String> = vec![theme_accent(theme)];
    let candidates = theme.colors.iter().skip(2).map(String::as_str).chain(FALLBACK);
    for c in candidates {
        let lc = c.to_ascii_lowercase();
        // 흰색·검정 계열 테마 색(배경·글자)은 차트 색으로 쓰지 않는다
        if matches!(lc.as_str(), "#ffffff" | "#fff" | "#000000" | "#000") || out.iter().any(|o| o.eq_ignore_ascii_case(c)) {
            continue;
        }
        out.push(c.to_string());
    }
    out
}

/// 대략적인 글자 폭 (한글·한자는 1em, 그 밖은 0.56em).
fn text_width(s: &str, fs: f32) -> f32 {
    s.chars().map(|c| if (c as u32) < 0x1100 { 0.56 } else { 1.0 }).sum::<f32>() * fs
}

/// 보기 좋은 눈금 간격 (1·2·5 × 10^n).
fn nice_step(range: f64, target: usize) -> f64 {
    if range <= 0.0 {
        return 1.0;
    }
    let raw = range / target.max(1) as f64;
    let mag = 10f64.powf(raw.log10().floor());
    let f = raw / mag;
    let nice = if f <= 1.0 {
        1.0
    } else if f <= 2.0 {
        2.0
    } else if f <= 5.0 {
        5.0
    } else {
        10.0
    };
    nice * mag
}

/// 값 표시 문자열 (천 단위 쉼표, 소수 둘째 자리까지).
pub fn format_value(v: f64) -> String {
    let neg = v < 0.0;
    let a = v.abs();
    let (int, frac) = if (a - a.round()).abs() < 1e-9 {
        (format!("{}", a.round() as i64), String::new())
    } else {
        let s = format!("{:.2}", a);
        let (i, f) = s.split_once('.').unwrap_or((&s, ""));
        let f = f.trim_end_matches('0');
        (i.to_string(), if f.is_empty() { String::new() } else { format!(".{f}") })
    };
    let mut grouped = String::new();
    for (i, ch) in int.chars().enumerate() {
        if i > 0 && (int.len() - i) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(ch);
    }
    format!("{}{grouped}{frac}", if neg { "-" } else { "" })
}

fn f(v: f64) -> String {
    num(v as f32)
}

struct Ctx<'a> {
    c: &'a ChartContent,
    fs: f32,
    text: String,
    colors: Vec<String>,
}

impl Ctx<'_> {
    fn series_color(&self, i: usize) -> String {
        color(self.c.series[i].color.as_deref().unwrap_or(&self.colors[i % self.colors.len()]))
    }
    #[allow(clippy::too_many_arguments)]
    fn label(&self, out: &mut String, x: f32, y: f32, anchor: &str, size: f32, s: &str, extra: &str) {
        let _ = write!(
            out,
            "<text x=\"{}\" y=\"{}\" text-anchor=\"{anchor}\" font-size=\"{}\" fill=\"{}\"{extra}>{}</text>",
            num(x),
            num(y),
            num(size),
            self.text,
            esc_text(s)
        );
    }
}

pub(crate) fn render_chart(out: &mut String, c: &ChartContent, theme: &Theme, w: f32, h: f32) {
    let (w, h) = (w.max(40.0), h.max(40.0));
    let fs = c.font_size.clamp(8.0, 96.0);
    let text = color(
        c.text_color
            .as_deref()
            .unwrap_or(theme.colors.first().map(String::as_str).unwrap_or("#111827")),
    );
    let cx = Ctx {
        c,
        fs,
        text,
        colors: palette(theme),
    };
    let _ = write!(
        out,
        "<svg class=\"sf-chart-svg{}\" viewBox=\"0 0 {} {}\" width=\"100%\" height=\"100%\" preserveAspectRatio=\"none\" role=\"img\" aria-label=\"{}\" style=\"display:block;overflow:visible;font-family:inherit\">",
        if c.animate { " sf-chart-anim" } else { "" },
        num(w),
        num(h),
        esc_attr(if c.title.is_empty() { "차트" } else { &c.title })
    );
    // 항목이나 계열이 없는 차트 (손으로 고친 파일 등): 빈 그림만 그린다.
    if c.series.is_empty() || c.categories.is_empty() {
        out.push_str("</svg>");
        return;
    }
    let pad = fs * 0.5;
    let mut top = pad;
    let mut bottom = h - pad;
    let mut right = w - pad;
    let left = pad;
    if !c.title.is_empty() {
        cx.label(out, w / 2.0, top + fs * 1.15, "middle", fs * 1.3, &c.title, " font-weight=\"700\"");
        top += fs * 1.9;
    }
    let pie = matches!(c.kind, ChartKind::Pie | ChartKind::Doughnut);
    let legend_items: Vec<(String, String)> = if pie {
        c.categories
            .iter()
            .enumerate()
            .map(|(i, n)| (n.clone(), color(&cx.colors[i % cx.colors.len()])))
            .collect()
    } else {
        c.series
            .iter()
            .enumerate()
            .map(|(i, s)| (s.name.clone(), cx.series_color(i)))
            .collect()
    };
    let lfs = fs * 0.85;
    match c.legend {
        LegendPosition::None => {}
        LegendPosition::Top | LegendPosition::Bottom => {
            let item_w: Vec<f32> = legend_items.iter().map(|(n, _)| lfs * 1.6 + text_width(n, lfs) + lfs).collect();
            let total: f32 = item_w.iter().sum();
            let y = if c.legend == LegendPosition::Top { top } else { bottom - lfs * 1.4 };
            let mut x = (w - total).max(0.0) / 2.0;
            for ((n, col), iw) in legend_items.iter().zip(&item_w) {
                let _ = write!(
                    out,
                    "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"{}\" fill=\"{col}\"/>",
                    num(x),
                    num(y + lfs * 0.25),
                    num(lfs * 0.9),
                    num(lfs * 0.9),
                    num(lfs * 0.15)
                );
                cx.label(out, x + lfs * 1.3, y + lfs * 1.05, "start", lfs, n, "");
                x += iw;
            }
            if c.legend == LegendPosition::Top {
                top += lfs * 2.0;
            } else {
                bottom -= lfs * 2.0;
            }
        }
        LegendPosition::Right => {
            let lw = legend_items.iter().map(|(n, _)| text_width(n, lfs)).fold(0.0, f32::max) + lfs * 2.2;
            let lh = legend_items.len() as f32 * lfs * 1.6;
            let mut y = top + ((bottom - top) - lh).max(0.0) / 2.0;
            let x = right - lw;
            for (n, col) in &legend_items {
                let _ = write!(
                    out,
                    "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"{}\" fill=\"{col}\"/>",
                    num(x),
                    num(y + lfs * 0.2),
                    num(lfs * 0.9),
                    num(lfs * 0.9),
                    num(lfs * 0.15)
                );
                cx.label(out, x + lfs * 1.3, y + lfs * 0.95, "start", lfs, n, "");
                y += lfs * 1.6;
            }
            right -= lw + pad;
        }
    }
    let area = (left, top, right.max(left + 10.0), bottom.max(top + 10.0));
    if pie {
        render_pie(out, &cx, area);
    } else {
        render_axes(out, &cx, area);
    }
    out.push_str("</svg>");
}

fn render_pie(out: &mut String, cx: &Ctx, (l, t, r, b): (f32, f32, f32, f32)) {
    let c = cx.c;
    let values: Vec<f64> = c.series[0]
        .values
        .iter()
        .take(c.categories.len())
        .map(|v| v.unwrap_or(0.0).max(0.0))
        .collect();
    let total: f64 = values.iter().sum();
    let (ox, oy) = ((l + r) / 2.0, (t + b) / 2.0);
    let rad = ((r - l).min(b - t) / 2.0 * 0.92).max(4.0) as f64;
    let inner = if c.kind == ChartKind::Doughnut { rad * 0.56 } else { 0.0 };
    let _ = write!(
        out,
        "<g class=\"sf-chart-pie\" style=\"transform-origin:{}px {}px\">",
        num(ox),
        num(oy)
    );
    if total <= 0.0 {
        let _ = write!(
            out,
            "<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{}\" stroke-opacity=\"0.3\"/>",
            num(ox),
            num(oy),
            f(rad),
            cx.text
        );
        out.push_str("</g>");
        return;
    }
    let (ox, oy) = (ox as f64, oy as f64);
    let pt = |a: f64, rr: f64| (ox + rr * a.cos(), oy + rr * a.sin());
    let mut a0 = -std::f64::consts::FRAC_PI_2;
    for (i, v) in values.iter().enumerate() {
        if *v <= 0.0 {
            continue;
        }
        let frac = v / total;
        let col = color(&cx.colors[i % cx.colors.len()]);
        let a1 = a0 + frac * std::f64::consts::TAU;
        let d = if frac > 0.9999 {
            // 한 조각이 전부: 원(도넛이면 고리) 두 반원
            let (x0, y0) = pt(0.0, rad);
            let (x1, y1) = pt(std::f64::consts::PI, rad);
            let mut d = format!(
                "M{} {}A{} {} 0 1 1 {} {}A{} {} 0 1 1 {} {}Z",
                f(x0),
                f(y0),
                f(rad),
                f(rad),
                f(x1),
                f(y1),
                f(rad),
                f(rad),
                f(x0),
                f(y0)
            );
            if inner > 0.0 {
                let (i0, j0) = pt(0.0, inner);
                let (i1, j1) = pt(std::f64::consts::PI, inner);
                let _ = write!(
                    d,
                    "M{} {}A{} {} 0 1 0 {} {}A{} {} 0 1 0 {} {}Z",
                    f(i0),
                    f(j0),
                    f(inner),
                    f(inner),
                    f(i1),
                    f(j1),
                    f(inner),
                    f(inner),
                    f(i0),
                    f(j0)
                );
            }
            d
        } else {
            let large = u8::from(a1 - a0 > std::f64::consts::PI);
            let (x0, y0) = pt(a0, rad);
            let (x1, y1) = pt(a1, rad);
            if inner > 0.0 {
                let (i1, j1) = pt(a1, inner);
                let (i0, j0) = pt(a0, inner);
                format!(
                    "M{} {}A{} {} 0 {large} 1 {} {}L{} {}A{} {} 0 {large} 0 {} {}Z",
                    f(x0),
                    f(y0),
                    f(rad),
                    f(rad),
                    f(x1),
                    f(y1),
                    f(i1),
                    f(j1),
                    f(inner),
                    f(inner),
                    f(i0),
                    f(j0)
                )
            } else {
                format!(
                    "M{} {}L{} {}A{} {} 0 {large} 1 {} {}Z",
                    f(ox),
                    f(oy),
                    f(x0),
                    f(y0),
                    f(rad),
                    f(rad),
                    f(x1),
                    f(y1)
                )
            }
        };
        let _ = write!(
            out,
            "<path class=\"sf-chart-slice\" d=\"{d}\" fill=\"{col}\" stroke=\"#fff\" stroke-width=\"2\" fill-rule=\"evenodd\"><title>{}: {}</title></path>",
            esc_text(c.categories.get(i).map(String::as_str).unwrap_or("")),
            format_value(*v)
        );
        if c.data_labels && frac >= 0.03 {
            let mid = (a0 + a1) / 2.0;
            let rr = if inner > 0.0 { (rad + inner) / 2.0 } else { rad * 0.64 };
            let (lx, ly) = pt(mid, rr);
            let _ = write!(
                out,
                "<text x=\"{}\" y=\"{}\" text-anchor=\"middle\" font-size=\"{}\" fill=\"#fff\" font-weight=\"700\">{}%</text>",
                f(lx),
                f(ly + cx.fs as f64 * 0.3),
                num(cx.fs * 0.9),
                format_value((frac * 1000.0).round() / 10.0)
            );
        }
        a0 = a1;
    }
    out.push_str("</g>");
}

fn render_axes(out: &mut String, cx: &Ctx, (l, t, r, b): (f32, f32, f32, f32)) {
    let c = cx.c;
    let n = c.categories.len();
    let horizontal = matches!(c.kind, ChartKind::Bar | ChartKind::StackedBar);
    let stacked = matches!(c.kind, ChartKind::StackedColumn | ChartKind::StackedBar);
    let afs = cx.fs * 0.8;

    // 값 범위
    let (mut lo, mut hi) = (0f64, 0f64);
    if stacked {
        for i in 0..n {
            let (mut pos, mut neg) = (0.0, 0.0);
            for s in &c.series {
                let v = s.values.get(i).copied().flatten().unwrap_or(0.0);
                if v >= 0.0 { pos += v } else { neg += v }
            }
            hi = hi.max(pos);
            lo = lo.min(neg);
        }
    } else {
        for v in c.series.iter().flat_map(|s| &s.values).flatten() {
            hi = hi.max(*v);
            lo = lo.min(*v);
        }
    }
    if hi == lo {
        hi = lo + 1.0;
    }
    let step = nice_step(hi - lo, 5);
    let lo = (lo / step).floor() * step;
    let hi = (hi / step).ceil() * step;
    let ticks: Vec<f64> = (0..=((hi - lo) / step).round() as usize).map(|k| lo + k as f64 * step).collect();

    // 축 이름 자리
    let value_label_w = ticks.iter().map(|v| text_width(&format_value(*v), afs)).fold(0.0, f32::max) + afs * 0.6;
    let cat_label_w = c.categories.iter().map(|s| text_width(s, afs)).fold(0.0, f32::max) + afs * 0.6;
    let (pl, pb) = if horizontal {
        (l + cat_label_w.min((r - l) * 0.35), b - afs * 1.6)
    } else {
        (l + value_label_w, b - afs * 1.6)
    };
    let (pt, pr) = (t + afs * 0.6, r);
    let (pw, ph) = ((pr - pl).max(1.0), (pb - pt).max(1.0));
    let val = |v: f64| -> f32 {
        let k = ((v - lo) / (hi - lo)) as f32;
        if horizontal { pl + k * pw } else { pb - k * ph }
    };
    let grid_col = &cx.text;

    // 눈금선과 값 이름
    for v in &ticks {
        let p = val(*v);
        if horizontal {
            if c.gridlines || *v == 0.0 {
                let _ = write!(
                    out,
                    "<line x1=\"{0}\" y1=\"{1}\" x2=\"{0}\" y2=\"{2}\" stroke=\"{grid_col}\" stroke-opacity=\"{3}\" stroke-width=\"1\"/>",
                    num(p),
                    num(pt),
                    num(pb),
                    if *v == 0.0 { "0.45" } else { "0.12" }
                );
            }
            cx.label(out, p, pb + afs * 1.25, "middle", afs, &format_value(*v), " fill-opacity=\"0.75\"");
        } else {
            if c.gridlines || *v == 0.0 {
                let _ = write!(
                    out,
                    "<line x1=\"{0}\" y1=\"{1}\" x2=\"{2}\" y2=\"{1}\" stroke=\"{grid_col}\" stroke-opacity=\"{3}\" stroke-width=\"1\"/>",
                    num(pl),
                    num(p),
                    num(pr),
                    if *v == 0.0 { "0.45" } else { "0.12" }
                );
            }
            cx.label(
                out,
                pl - afs * 0.4,
                p + afs * 0.35,
                "end",
                afs,
                &format_value(*v),
                " fill-opacity=\"0.75\"",
            );
        }
    }

    // 항목 이름
    let band = if horizontal { ph } else { pw } / n as f32;
    for (i, name) in c.categories.iter().enumerate() {
        let mid = band * (i as f32 + 0.5);
        if horizontal {
            cx.label(out, pl - afs * 0.4, pt + mid + afs * 0.35, "end", afs, name, "");
        } else {
            cx.label(out, pl + mid, pb + afs * 1.25, "middle", afs, name, "");
        }
    }

    let zero = val(0f64.clamp(lo, hi));
    match c.kind {
        ChartKind::Line | ChartKind::Area => {
            for (si, s) in c.series.iter().enumerate() {
                let col = cx.series_color(si);
                let pts: Vec<(f32, f32, f64)> = s
                    .values
                    .iter()
                    .enumerate()
                    .filter_map(|(i, v)| v.map(|v| (pl + band * (i as f32 + 0.5), val(v), v)))
                    .collect();
                if pts.is_empty() {
                    continue;
                }
                let line: String = pts
                    .iter()
                    .enumerate()
                    .map(|(k, (x, y, _))| format!("{}{} {}", if k == 0 { "M" } else { "L" }, num(*x), num(*y)))
                    .collect();
                let _ = write!(out, "<g class=\"sf-chart-series\" style=\"--sf-i:{si}\">");
                if c.kind == ChartKind::Area {
                    let (fx, _, _) = pts[0];
                    let (lx, _, _) = pts[pts.len() - 1];
                    let _ = write!(
                        out,
                        "<path class=\"sf-chart-area\" d=\"{line}L{} {}L{} {}Z\" fill=\"{col}\" fill-opacity=\"0.32\"/>",
                        num(lx),
                        num(zero),
                        num(fx),
                        num(zero)
                    );
                }
                let _ = write!(
                    out,
                    "<path class=\"sf-chart-line\" d=\"{line}\" pathLength=\"1\" fill=\"none\" stroke=\"{col}\" stroke-width=\"{}\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/>",
                    num(cx.fs * 0.18)
                );
                if c.kind == ChartKind::Line {
                    for (x, y, v) in &pts {
                        let _ = write!(
                            out,
                            "<circle class=\"sf-chart-dot\" cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"{col}\" stroke=\"#fff\" stroke-width=\"2\"><title>{}: {}</title></circle>",
                            num(*x),
                            num(*y),
                            num(cx.fs * 0.28),
                            esc_text(&s.name),
                            format_value(*v)
                        );
                    }
                }
                if c.data_labels {
                    for (x, y, v) in &pts {
                        cx.label(out, *x, y - cx.fs * 0.55, "middle", afs, &format_value(*v), " font-weight=\"600\"");
                    }
                }
                out.push_str("</g>");
            }
        }
        _ => {
            // 막대
            let groups = if stacked { 1 } else { c.series.len() };
            let inner = band * 0.72;
            let bw = inner / groups as f32;
            let mut pos_acc = vec![0f64; n];
            let mut neg_acc = vec![0f64; n];
            for (si, s) in c.series.iter().enumerate() {
                let col = cx.series_color(si);
                let _ = write!(out, "<g class=\"sf-chart-series\" style=\"--sf-i:{si}\">");
                for (i, v) in s.values.iter().take(n).enumerate() {
                    let Some(v) = *v else { continue };
                    let (from, to) = if stacked {
                        let acc = if v >= 0.0 { &mut pos_acc[i] } else { &mut neg_acc[i] };
                        let from = *acc;
                        *acc += v;
                        (from, *acc)
                    } else {
                        (0.0, v)
                    };
                    let (a, z) = (val(from.clamp(lo, hi)), val(to.clamp(lo, hi)));
                    let slot = band * i as f32 + (band - inner) / 2.0 + if stacked { 0.0 } else { bw * si as f32 };
                    let gap = if stacked || groups == 1 { 0.0 } else { bw * 0.08 };
                    let (x, y, ww, hh, origin) = if horizontal {
                        (
                            a.min(z),
                            pt + slot + gap / 2.0,
                            (z - a).abs(),
                            bw - gap,
                            if v >= 0.0 { "left" } else { "right" },
                        )
                    } else {
                        (
                            pl + slot + gap / 2.0,
                            a.min(z),
                            bw - gap,
                            (z - a).abs(),
                            if v >= 0.0 { "bottom" } else { "top" },
                        )
                    };
                    let _ = write!(
                        out,
                        "<rect class=\"sf-chart-bar\" x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"{col}\" style=\"transform-origin:{origin}\"><title>{} · {}: {}</title></rect>",
                        num(x),
                        num(y),
                        num(ww.max(0.0)),
                        num(hh.max(0.0)),
                        esc_text(&c.categories[i]),
                        esc_text(&s.name),
                        format_value(v)
                    );
                    if c.data_labels {
                        let text = format_value(v);
                        if stacked {
                            let (lx, ly) = (x + ww / 2.0, y + hh / 2.0 + afs * 0.35);
                            if (if horizontal { ww } else { hh }) > afs * 1.2 {
                                let _ = write!(
                                    out,
                                    "<text x=\"{}\" y=\"{}\" text-anchor=\"middle\" font-size=\"{}\" fill=\"#fff\" font-weight=\"600\">{}</text>",
                                    num(lx),
                                    num(ly),
                                    num(afs),
                                    esc_text(&text)
                                );
                            }
                        } else if horizontal {
                            let lx = if v >= 0.0 { x + ww + afs * 0.3 } else { x - afs * 0.3 };
                            cx.label(
                                out,
                                lx,
                                y + hh / 2.0 + afs * 0.35,
                                if v >= 0.0 { "start" } else { "end" },
                                afs,
                                &text,
                                " font-weight=\"600\"",
                            );
                        } else {
                            let ly = if v >= 0.0 { y - afs * 0.35 } else { y + hh + afs * 1.1 };
                            cx.label(out, x + ww / 2.0, ly, "middle", afs, &text, " font-weight=\"600\"");
                        }
                    }
                }
                out.push_str("</g>");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chart(kind: ChartKind) -> ChartContent {
        ChartContent {
            kind,
            categories: vec!["1분기".into(), "2분기".into(), "3분기".into()],
            series: vec![
                ChartSeries {
                    name: "서울".into(),
                    values: vec![Some(120.0), Some(-30.0), None],
                    color: None,
                },
                ChartSeries {
                    name: "부산".into(),
                    values: vec![Some(80.0), Some(92.5), Some(101.0)],
                    color: Some("#ff0000".into()),
                },
            ],
            title: "매출 <단위>".into(),
            legend: LegendPosition::Right,
            data_labels: true,
            gridlines: true,
            font_size: 22.0,
            text_color: None,
            animate: true,
        }
    }

    #[test]
    fn every_kind_renders_valid_looking_svg() {
        for kind in [
            ChartKind::Column,
            ChartKind::StackedColumn,
            ChartKind::Bar,
            ChartKind::StackedBar,
            ChartKind::Line,
            ChartKind::Area,
            ChartKind::Pie,
            ChartKind::Doughnut,
        ] {
            let mut out = String::new();
            render_chart(&mut out, &chart(kind), &Theme::default(), 1200.0, 700.0);
            assert!(out.starts_with("<svg") && out.ends_with("</svg>"), "{kind:?}");
            assert!(out.contains("매출 &lt;단위&gt;"), "{kind:?}");
            assert!(!out.contains("NaN") && !out.contains("inf"), "{kind:?}: {out}");
        }
        let mut out = String::new();
        render_chart(&mut out, &chart(ChartKind::Column), &Theme::default(), 1200.0, 700.0);
        assert_eq!(out.matches("class=\"sf-chart-bar\"").count(), 5, "빈 값은 막대 없음");
        assert!(out.contains("fill=\"#ff0000\""));
    }

    #[test]
    fn value_format_and_validation() {
        assert_eq!(format_value(1234567.0), "1,234,567");
        assert_eq!(format_value(-0.5), "-0.5");
        assert_eq!(format_value(12.345), "12.35");
        let mut c = chart(ChartKind::Pie);
        assert!(c.validate().is_ok());
        c.series[0].values.pop();
        assert!(c.validate().is_err());
    }
}
