//! 다이어그램 → 정적 마크업. 상자는 요소 크기 대비 %로 둔 `<div>`(글자 줄바꿈이 자연스럽다),
//! 연결선·화살표는 요소 크기 좌표의 SVG 한 장.

use std::fmt::Write as _;

use super::html::{color, esc_text, num};
use super::objects::theme_accent;
use crate::model::*;

const COLORFUL: [&str; 8] = [
    "#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16",
];

/// 최상위 항목과 그 아래 항목들.
struct Top<'a> {
    text: &'a str,
    children: Vec<&'a DiagramItem>,
}

fn tops(items: &[DiagramItem]) -> Vec<Top<'_>> {
    let mut out: Vec<Top> = vec![];
    for it in items {
        if it.level == 0 || out.is_empty() {
            out.push(Top {
                text: &it.text,
                children: vec![],
            });
        } else if let Some(t) = out.last_mut() {
            t.children.push(it);
        }
    }
    out
}

struct Ctx<'a> {
    d: &'a DiagramContent,
    base: String,
    w: f32,
    h: f32,
    svg: String,
    /// 첫 번째 그리기에서 모은 가장 작은 자동 글자 크기. 두 번째 그리기는 이 값으로 통일한다.
    min_font: f32,
    uniform: Option<f32>,
}

/// 상자 하나.
struct Node<'a> {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    text: &'a str,
    children: &'a [&'a DiagramItem],
    /// 색 순번 (Gradient·Colorful)
    index: usize,
    count: usize,
    /// "round" | "circle" | "clip:<polygon>" | "rect"
    shape: &'a str,
    /// 0..1 반투명 (벤 다이어그램)
    alpha: f32,
    /// 글자 위치 옮김 (px, 벤 다이어그램: 겹치지 않는 바깥쪽으로)
    shift: (f32, f32),
}

impl Ctx<'_> {
    fn fill(&self, index: usize, count: usize) -> String {
        match self.d.palette {
            DiagramPalette::Colorful => COLORFUL[index % COLORFUL.len()].to_string(),
            DiagramPalette::Gradient if count > 1 => {
                let k = 100 - (index * 50 / (count - 1).max(1));
                format!("color-mix(in srgb,{} {k}%,#fff)", self.base)
            }
            _ => self.base.clone(),
        }
    }

    fn font(&mut self, w: f32, h: f32, text: &str, extra_lines: usize) -> f32 {
        if let Some(f) = self.d.font_size.or(self.uniform) {
            return f;
        }
        let (chars, lines) = (text_units(text), 1.0 + extra_lines as f32 * 0.8);
        let f = auto_font(w, h, chars, lines);
        self.min_font = self.min_font.min(f);
        f
    }

    fn node(&mut self, out: &mut String, n: &Node) {
        let outline = self.d.palette == DiagramPalette::Outline;
        let fill = self.fill(n.index, n.count);
        let mut css = format!(
            "left:{}%;top:{}%;width:{}%;height:{}%;",
            num(n.x / self.w * 100.0),
            num(n.y / self.h * 100.0),
            num(n.w / self.w * 100.0),
            num(n.h / self.h * 100.0)
        );
        if outline {
            let bg = if n.alpha < 1.0 { "transparent" } else { "#fff" };
            let _ = write!(css, "background:{bg};color:{fill};border:3px solid {fill};");
        } else if n.alpha < 1.0 {
            let _ = write!(
                css,
                "background:color-mix(in srgb,{fill} {}%,transparent);color:#fff;",
                (n.alpha * 100.0) as u32
            );
        } else {
            let _ = write!(css, "background:{fill};color:#fff;");
        }
        match n.shape {
            "circle" => css.push_str("border-radius:50%;"),
            "round" => {
                let _ = write!(css, "border-radius:{}px;", num(n.w.min(n.h) * 0.12));
            }
            s if s.starts_with("clip:") => {
                let _ = write!(css, "clip-path:polygon({});", &s[5..]);
                // 피라미드 꼭대기처럼 위가 좁은 조각은 글자를 아래쪽에
                if s.starts_with("clip:50% 0,50% 0") {
                    css.push_str("justify-content:flex-end;padding-bottom:8%;");
                }
            }
            _ => {}
        }
        let fs = self.font(n.w, n.h, n.text, n.children.len());
        let _ = write!(css, "font-size:{}px;padding:{}px;", num(fs), num((n.w.min(n.h) * 0.08).min(fs)));
        let shift = if n.shift == (0.0, 0.0) {
            String::new()
        } else {
            format!(" style=\"transform:translate({}px,{}px)\"", num(n.shift.0), num(n.shift.1))
        };
        let _ = write!(
            out,
            "<div class=\"sf-dg-node\" style=\"{css}\"><div class=\"sf-dg-text\"{shift}>{}</div>",
            esc_text(n.text)
        );
        if !n.children.is_empty() {
            out.push_str("<ul class=\"sf-dg-sub\">");
            for c in n.children {
                let _ = write!(
                    out,
                    "<li style=\"margin-left:{}em\">{}</li>",
                    num((c.level.saturating_sub(1)) as f32 * 0.9),
                    esc_text(&c.text)
                );
            }
            out.push_str("</ul>");
        }
        out.push_str("</div>");
    }

    fn line(&mut self, pts: &[(f32, f32)], arrow: bool) {
        let col = if self.d.palette == DiagramPalette::Outline {
            self.base.clone()
        } else {
            "#94a3b8".into()
        };
        let d: String = pts
            .iter()
            .enumerate()
            .map(|(i, (x, y))| format!("{}{} {}", if i == 0 { "M" } else { "L" }, num(*x), num(*y)))
            .collect();
        let _ = write!(
            self.svg,
            "<path d=\"{d}\" fill=\"none\" stroke=\"{col}\" stroke-width=\"3\" stroke-linejoin=\"round\"/>"
        );
        if arrow && pts.len() >= 2 {
            let (x1, y1) = pts[pts.len() - 1];
            let (x0, y0) = pts[pts.len() - 2];
            self.arrow_head(x1, y1, (y1 - y0).atan2(x1 - x0), 14.0, &col);
        }
    }

    fn arrow_head(&mut self, x: f32, y: f32, ang: f32, size: f32, col: &str) {
        let p = |a: f32, r: f32| (x + r * a.cos(), y + r * a.sin());
        let (ax, ay) = p(ang + 2.6, size);
        let (bx, by) = p(ang - 2.6, size);
        let _ = write!(
            self.svg,
            "<path d=\"M{} {}L{} {}L{} {}Z\" fill=\"{col}\"/>",
            num(x),
            num(y),
            num(ax),
            num(ay),
            num(bx),
            num(by)
        );
    }
}

fn text_units(text: &str) -> f32 {
    text.chars()
        .map(|c| if (c as u32) < 0x1100 { 0.55 } else { 1.0 })
        .sum::<f32>()
        .max(2.0)
}

/// 상자에 맞는 글자 크기 (글자 면적·높이·폭 기준).
fn auto_font(w: f32, h: f32, chars: f32, lines: f32) -> f32 {
    let by_area = ((w * 0.82) * (h * 0.7) / (chars * 1.35 * lines)).sqrt();
    by_area.min(h * 0.4 / lines).min(w * 0.3).clamp(12.0, 64.0)
}

pub(crate) fn render_diagram(out: &mut String, d: &DiagramContent, theme: &Theme, w: f32, h: f32) {
    let (w, h) = (w.max(40.0), h.max(40.0));
    let mut cx = Ctx {
        d,
        base: color(d.color.as_deref().unwrap_or(&theme_accent(theme))),
        w,
        h,
        svg: String::new(),
        min_font: f32::MAX,
        uniform: None,
    };
    // 1차: 상자마다 맞는 글자 크기 중 가장 작은 값을 찾는다. 2차: 그 크기로 통일해 그린다.
    let mut nodes = String::new();
    layout(&mut cx, &mut nodes);
    if d.font_size.is_none() && cx.min_font < f32::MAX {
        cx.uniform = Some(cx.min_font);
    }
    cx.svg.clear();
    nodes.clear();
    layout(&mut cx, &mut nodes);
    let _ = write!(
        out,
        "<div class=\"sf-dg\" role=\"region\" aria-label=\"다이어그램\"><svg class=\"sf-dg-lines\" viewBox=\"0 0 {} {}\" preserveAspectRatio=\"none\" aria-hidden=\"true\">{}</svg>{nodes}</div>",
        num(w),
        num(h),
        cx.svg
    );
}

fn layout(cx: &mut Ctx, nodes: &mut String) {
    let d = cx.d;
    let (w, h) = (cx.w, cx.h);
    let tops = tops(&d.items);
    let n = tops.len().max(1);
    match d.layout {
        DiagramLayout::Process => {
            let gap = (w * 0.05).min(80.0);
            let bw = (w - gap * (n - 1) as f32) / n as f32;
            let bh = h.min((bw * 0.8).max(h * 0.45));
            let y = (h - bh) / 2.0;
            for (i, t) in tops.iter().enumerate() {
                let x = i as f32 * (bw + gap);
                cx.node(nodes, &node(x, y, bw, bh, t, i, n, "round"));
                if i + 1 < n {
                    let (ax, ay) = (x + bw + gap * 0.18, h / 2.0);
                    let s = gap * 0.64;
                    let col = if d.palette == DiagramPalette::Outline {
                        cx.base.clone()
                    } else {
                        "#94a3b8".into()
                    };
                    let _ = write!(
                        cx.svg,
                        "<path d=\"M{} {}L{} {}L{} {}Z\" fill=\"{col}\"/>",
                        num(ax),
                        num(ay - s * 0.5),
                        num(ax + s),
                        num(ay),
                        num(ax),
                        num(ay + s * 0.5)
                    );
                }
            }
        }
        DiagramLayout::Chevron => {
            let ov = 0.14;
            let bw = w / (n as f32 - (n - 1) as f32 * ov);
            let bh = h.min(bw * 0.6);
            let y = (h - bh) / 2.0;
            for (i, t) in tops.iter().enumerate() {
                let x = i as f32 * bw * (1.0 - ov);
                let shape = if i == 0 {
                    "clip:0 0,86% 0,100% 50%,86% 100%,0 100%"
                } else {
                    "clip:0 0,86% 0,100% 50%,86% 100%,0 100%,14% 50%"
                };
                let mut nd = node(x, y, bw, bh, t, i, n, shape);
                nd.children = &[];
                cx.node(nodes, &nd);
            }
        }
        DiagramLayout::Cycle => {
            let m = w.min(h);
            let s = (m * 0.3).min(std::f32::consts::TAU * (m / 2.0) / n as f32 * 0.62);
            let r = m / 2.0 - s / 2.0;
            let (ox, oy) = (w / 2.0, h / 2.0);
            let ang = |i: f32| -std::f32::consts::FRAC_PI_2 + i * std::f32::consts::TAU / n as f32;
            for (i, t) in tops.iter().enumerate() {
                let a = ang(i as f32);
                let mut nd = node(ox + r * a.cos() - s / 2.0, oy + r * a.sin() - s / 2.0, s, s, t, i, n, "circle");
                nd.children = &[];
                cx.node(nodes, &nd);
            }
            if n > 1 {
                let delta = (s / 2.0) / r * 1.25;
                for i in 0..n {
                    let (a0, a1) = (ang(i as f32) + delta, ang(i as f32 + 1.0) - delta);
                    if a1 <= a0 {
                        continue;
                    }
                    let steps = 16;
                    let pts: Vec<(f32, f32)> = (0..=steps)
                        .map(|k| {
                            let a = a0 + (a1 - a0) * k as f32 / steps as f32;
                            (ox + r * a.cos(), oy + r * a.sin())
                        })
                        .collect();
                    cx.line(&pts, true);
                }
            }
        }
        DiagramLayout::Hierarchy => hierarchy(cx, nodes),
        DiagramLayout::List => {
            let gap = h * 0.03;
            let rh = (h - gap * (n - 1) as f32) / n as f32;
            let any_children = tops.iter().any(|t| !t.children.is_empty());
            // 오른쪽 칸 글자 크기는 모든 줄에서 같게
            let panel_fs = tops
                .iter()
                .filter(|t| !t.children.is_empty())
                .map(|t| {
                    let longest = t.children.iter().map(|c| text_units(&c.text)).fold(2.0, f32::max);
                    auto_font(w * 0.62, rh, longest, t.children.len() as f32) * 0.8
                })
                .fold(64.0, f32::min);
            for (i, t) in tops.iter().enumerate() {
                let y = i as f32 * (rh + gap);
                let lw = if any_children { w * 0.32 } else { w };
                let mut nd = node(0.0, y, lw, rh, t, i, n, "round");
                nd.children = &[];
                cx.node(nodes, &nd);
                if any_children {
                    let fill = cx.fill(i, n);
                    let fs = panel_fs;
                    let _ = write!(
                        nodes,
                        "<div class=\"sf-dg-node sf-dg-panel\" style=\"left:{}%;top:{}%;width:{}%;height:{}%;border-left:6px solid {fill};font-size:{}px\"><ul class=\"sf-dg-sub\">",
                        num(34.0),
                        num(y / h * 100.0),
                        num(66.0),
                        num(rh / h * 100.0),
                        num(d.font_size.map(|f| f * 0.8).unwrap_or(fs))
                    );
                    for c in &t.children {
                        let _ = write!(nodes, "<li>{}</li>", esc_text(&c.text));
                    }
                    nodes.push_str("</ul></div>");
                }
            }
        }
        DiagramLayout::Pyramid | DiagramLayout::Funnel => {
            let pw = w.min(h * 1.4);
            let x0 = (w - pw) / 2.0;
            let gap = h * 0.015;
            let lh = (h - gap * (n - 1) as f32) / n as f32;
            for (i, t) in tops.iter().enumerate() {
                let (a, b) = if d.layout == DiagramLayout::Pyramid {
                    (i as f32 / n as f32, (i + 1) as f32 / n as f32)
                } else {
                    // 깔때기: 위가 넓고 아래는 30%까지 좁아진다
                    let k = |j: f32| 1.0 - 0.7 * j / n as f32;
                    (k(i as f32), k(i as f32 + 1.0))
                };
                let (tl, tr) = (50.0 - a * 50.0, 50.0 + a * 50.0);
                let (bl, br) = (50.0 - b * 50.0, 50.0 + b * 50.0);
                let shape = format!("clip:{}% 0,{}% 0,{}% 100%,{}% 100%", num(tl), num(tr), num(br), num(bl));
                let mut nd = node(x0, i as f32 * (lh + gap), pw, lh, t, i, n, "");
                nd.shape = &shape;
                nd.children = &[];
                cx.node(nodes, &nd);
            }
        }
        DiagramLayout::Venn => {
            let m = w.min(h);
            let (dia, off) = match n {
                1 => (m * 0.9, 0.0),
                2 => ((h * 0.9).min(w / 1.65), 0.0),
                _ => (m * 0.6, m * 0.2),
            };
            for (i, t) in tops.iter().enumerate() {
                let (cxp, cyp) = if n == 2 {
                    (w / 2.0 + (i as f32 - 0.5) * dia * 0.62, h / 2.0)
                } else {
                    let a = -std::f32::consts::FRAC_PI_2 + i as f32 * std::f32::consts::TAU / n as f32;
                    (w / 2.0 + off * a.cos(), h / 2.0 + off * a.sin())
                };
                let mut nd = node(cxp - dia / 2.0, cyp - dia / 2.0, dia, dia, t, i, n, "circle");
                nd.alpha = 0.62;
                // 글자는 원 가운데에서 다이어그램 바깥쪽으로 (겹친 부분을 피한다)
                let (vx, vy) = (cxp - w / 2.0, cyp - h / 2.0);
                let len = (vx * vx + vy * vy).sqrt();
                if len > 0.5 {
                    nd.shift = (vx / len * dia * 0.2, vy / len * dia * 0.2);
                }
                nd.children = &[];
                cx.node(nodes, &nd);
            }
        }
        DiagramLayout::Radial => {
            let flat: Vec<&DiagramItem> = d.items.iter().collect();
            let m = w.min(h);
            let others = flat.len().saturating_sub(1).max(1);
            let s1 = (m * 0.24).min(std::f32::consts::TAU * m * 0.38 / others as f32 * 0.7);
            let s0 = (m * 0.32).max(s1);
            let r = m / 2.0 - s1 / 2.0;
            let (ox, oy) = (w / 2.0, h / 2.0);
            for i in 1..flat.len() {
                let a = -std::f32::consts::FRAC_PI_2 + (i - 1) as f32 * std::f32::consts::TAU / others as f32;
                cx.line(&[(ox, oy), (ox + r * a.cos(), oy + r * a.sin())], false);
            }
            for (i, it) in flat.iter().enumerate() {
                let (x, y, s) = if i == 0 {
                    (ox - s0 / 2.0, oy - s0 / 2.0, s0)
                } else {
                    let a = -std::f32::consts::FRAC_PI_2 + (i - 1) as f32 * std::f32::consts::TAU / others as f32;
                    (ox + r * a.cos() - s1 / 2.0, oy + r * a.sin() - s1 / 2.0, s1)
                };
                let nd = Node {
                    x,
                    y,
                    w: s,
                    h: s,
                    text: &it.text,
                    children: &[],
                    index: i,
                    count: flat.len(),
                    shape: "circle",
                    alpha: 1.0,
                    shift: (0.0, 0.0),
                };
                cx.node(nodes, &nd);
            }
        }
        DiagramLayout::Timeline => {
            let mid = h / 2.0;
            cx.line(&[(0.0, mid), (w, mid)], true);
            let slot = w / n as f32;
            let bw = slot * 0.88;
            let bh = h * 0.38;
            for (i, t) in tops.iter().enumerate() {
                let cxp = slot * (i as f32 + 0.5);
                let up = i % 2 == 0;
                let y = if up { mid - bh - h * 0.06 } else { mid + h * 0.06 };
                cx.line(&[(cxp, mid), (cxp, if up { y + bh } else { y })], false);
                let fill = cx.fill(i, n);
                let _ = write!(
                    cx.svg,
                    "<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"{fill}\" stroke=\"#fff\" stroke-width=\"3\"/>",
                    num(cxp),
                    num(mid),
                    num((h * 0.025).max(6.0))
                );
                cx.node(nodes, &node(cxp - bw / 2.0, y, bw, bh, t, i, n, "round"));
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn node<'a>(x: f32, y: f32, w: f32, h: f32, t: &'a Top<'a>, index: usize, count: usize, shape: &'a str) -> Node<'a> {
    Node {
        x,
        y,
        w,
        h,
        text: t.text,
        children: &t.children,
        index,
        count,
        shape,
        alpha: 1.0,
        shift: (0.0, 0.0),
    }
}

/// 조직도: 들여쓰기로 나무를 만들고 잎 개수로 가로 자리를 나눈다.
fn hierarchy(cx: &mut Ctx, nodes: &mut String) {
    let items = &cx.d.items;
    // 부모 찾기 (자기보다 얕은 가장 가까운 앞 항목)
    let mut parent: Vec<Option<usize>> = vec![None; items.len()];
    let mut depth = vec![0usize; items.len()];
    let mut stack: Vec<usize> = vec![];
    for (i, it) in items.iter().enumerate() {
        while let Some(&top) = stack.last() {
            if items[top].level >= it.level {
                stack.pop();
            } else {
                break;
            }
        }
        parent[i] = stack.last().copied();
        depth[i] = parent[i].map(|p| depth[p] + 1).unwrap_or(0);
        stack.push(i);
    }
    let children = |p: Option<usize>| -> Vec<usize> { (0..items.len()).filter(|&i| parent[i] == p).collect() };
    fn leaves(i: usize, kids: &dyn Fn(Option<usize>) -> Vec<usize>) -> usize {
        let k = kids(Some(i));
        if k.is_empty() {
            1
        } else {
            k.iter().map(|&c| leaves(c, kids)).sum()
        }
    }
    let total: usize = children(None).iter().map(|&r| leaves(r, &children)).sum::<usize>().max(1);
    let levels = depth.iter().max().copied().unwrap_or(0) + 1;
    let (w, h) = (cx.w, cx.h);
    let row = h / levels as f32;
    let bh = row * 0.62;
    let col = w / total as f32;
    let bw = (col * 0.88).min(w * 0.34);
    let mut pos = vec![(0f32, 0f32); items.len()];
    // 깊이 우선으로 잎 자리 배정
    fn place(
        i: usize,
        start: f32,
        kids: &dyn Fn(Option<usize>) -> Vec<usize>,
        col: f32,
        row: f32,
        depth: &[usize],
        pos: &mut [(f32, f32)],
    ) -> f32 {
        let k = kids(Some(i));
        let width = if k.is_empty() {
            col
        } else {
            let mut s = start;
            for c in &k {
                s += place(*c, s, kids, col, row, depth, pos);
            }
            s - start
        };
        pos[i] = (start + width / 2.0, depth[i] as f32 * row);
        width
    }
    let mut s = 0.0;
    for r in children(None) {
        s += place(r, s, &children, col, row, &depth, &mut pos);
    }
    for (i, p) in parent.iter().enumerate() {
        if let Some(p) = p {
            let (px, py) = pos[*p];
            let (x, y) = pos[i];
            let by = py + (row - bh) / 2.0 + bh;
            let ty = y + (row - bh) / 2.0;
            let my = (by + ty) / 2.0;
            cx.line(&[(px, by), (px, my), (x, my), (x, ty)], false);
        }
    }
    for (i, it) in items.iter().enumerate() {
        let (x, y) = pos[i];
        let nd = Node {
            x: x - bw / 2.0,
            y: y + (row - bh) / 2.0,
            w: bw,
            h: bh,
            text: &it.text,
            children: &[],
            index: depth[i],
            count: levels,
            shape: "round",
            alpha: 1.0,
            shift: (0.0, 0.0),
        };
        cx.node(nodes, &nd);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn items(spec: &[(&str, u8)]) -> Vec<DiagramItem> {
        spec.iter()
            .map(|(t, l)| DiagramItem {
                text: t.to_string(),
                level: *l,
            })
            .collect()
    }

    #[test]
    fn every_layout_renders_nodes() {
        let its = items(&[("기획", 0), ("조사", 1), ("개발", 0), ("설계", 1), ("구현", 1), ("출시", 0)]);
        for layout in [
            DiagramLayout::Process,
            DiagramLayout::Chevron,
            DiagramLayout::Cycle,
            DiagramLayout::Hierarchy,
            DiagramLayout::List,
            DiagramLayout::Pyramid,
            DiagramLayout::Funnel,
            DiagramLayout::Venn,
            DiagramLayout::Radial,
            DiagramLayout::Timeline,
        ] {
            for palette in [
                DiagramPalette::Accent,
                DiagramPalette::Gradient,
                DiagramPalette::Colorful,
                DiagramPalette::Outline,
            ] {
                let d = DiagramContent {
                    layout,
                    items: its.clone(),
                    palette,
                    color: None,
                    font_size: None,
                };
                let mut out = String::new();
                render_diagram(&mut out, &d, &Theme::default(), 1400.0, 700.0);
                assert!(out.contains("기획") && out.contains("출시"), "{layout:?}");
                assert!(!out.contains("NaN") && !out.contains("inf"), "{layout:?}: {out}");
            }
        }
        // 조직도는 모든 항목이 상자, 연결선은 부모가 있는 수만큼
        let d = DiagramContent {
            layout: DiagramLayout::Hierarchy,
            items: its,
            palette: DiagramPalette::Accent,
            color: None,
            font_size: None,
        };
        let mut out = String::new();
        render_diagram(&mut out, &d, &Theme::default(), 1400.0, 700.0);
        assert_eq!(out.matches("class=\"sf-dg-node\"").count(), 6);
        assert_eq!(out.matches("<path d=\"M").count(), 3);
    }
}
