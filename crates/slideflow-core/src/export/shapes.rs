//! 도형 기하. 도형 종류·크기·조절값 → SVG 경로 조각과 조절 핸들.
//!
//! - 모든 도형은 요소 크기(px) 좌표로 그린다 (`viewBox="0 0 w h"`).
//! - 조절값(`adjust`)은 도형마다 뜻이 다르다. 보통 짧은 변(`s = min(w, h)`)에 대한 비율이고,
//!   각도는 도(0 = 오른쪽, 시계 방향). 빠진 값은 기본값, 범위를 벗어나면 잘라 쓴다.
//! - 핸들은 편집 화면의 노란 점. 선분 위를 움직이는 값([`Handle::L`]), 두 값을 함께 움직이는 점
//!   ([`Handle::Xy`]), 각도([`Handle::A`]) 세 가지라 UI 는 도형을 몰라도 끌기를 값으로 바꿀 수 있다.
//! - 모양은 이 프로젝트에서 새로 그린 것이다.

use std::f32::consts::PI;
use std::fmt::Write as _;

use serde::Serialize;

use super::html::{color, esc_attr, num};
use crate::model::{BorderStyle, Content, Element, Fill, GradientShape, ImageFit, ShapeKind};

/// 경로 조각을 칠하는 방법.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PartKind {
    /// 요소 채우기 + 테두리
    Fill,
    /// 채우기 + 검정(음수)·흰색(양수) 덧칠 + 테두리 (입체 면)
    Shade(f32),
    /// 채우기만 (테두리 없음)
    FillOnly,
    /// 테두리 선만 (선·괄호·안쪽 선)
    Stroke,
    /// 선 색으로 채움 (화살촉)
    Head,
    /// 단추 그림: 채우기를 어둡게, 테두리 없음
    Icon,
    /// 단추 그림 선: 어두운 색, 굵기 = 짧은 변 비율
    IconLine(f32),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub d: String,
    pub kind: PartKind,
    pub evenodd: bool,
    /// 화살촉 끝 (선 굵기에 맞춰 이 점을 중심으로 키운다)
    pub tip: Option<(f32, f32)>,
}

/// 편집 화면 조절 핸들 (요소 px 좌표).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "t")]
pub enum Handle {
    /// 값 i 가 min 일 때 a, max 일 때 b. 그 사이 선분을 움직인다.
    L {
        i: usize,
        a: [f32; 2],
        b: [f32; 2],
        min: f32,
        max: f32,
    },
    /// 위치 = o + (값ix·sx, 값iy·sy)
    Xy {
        ix: usize,
        iy: usize,
        o: [f32; 2],
        sx: f32,
        sy: f32,
        min: [f32; 2],
        max: [f32; 2],
    },
    /// 값 i 는 각도(도). 위치 = c + (rx·cos, ry·sin)
    A { i: usize, c: [f32; 2], rx: f32, ry: f32 },
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Geom {
    pub parts: Vec<Part>,
    pub handles: Vec<Handle>,
}

/// 좌표 바꾸기: 한 방향으로 그린 도형을 뒤집거나 돌려 다른 방향 도형으로 쓴다.
#[derive(Debug, Clone, Copy)]
enum Map {
    Id,
    /// x → W - x
    Mx(f32),
    /// (x, y) → (y, x)
    T,
    /// (x, y) → (y, W - x)  (오른쪽 → 위)
    Tm(f32),
}

impl Map {
    fn ap(self, x: f32, y: f32) -> (f32, f32) {
        match self {
            Map::Id => (x, y),
            Map::Mx(w) => (w - x, y),
            Map::T => (y, x),
            Map::Tm(w) => (y, w - x),
        }
    }
    fn mirror(self) -> bool {
        matches!(self, Map::Mx(_) | Map::T)
    }
    fn swap(self) -> bool {
        matches!(self, Map::T | Map::Tm(_))
    }
}

/// 경로 만들기.
struct P {
    d: String,
    map: Map,
}

impl P {
    fn new() -> Self {
        P {
            d: String::new(),
            map: Map::Id,
        }
    }
    fn with(map: Map) -> Self {
        P { d: String::new(), map }
    }
    fn pt(&mut self, x: f32, y: f32) {
        let (x, y) = self.map.ap(x, y);
        let _ = write!(self.d, "{} {} ", num(x), num(y));
    }
    fn m(&mut self, x: f32, y: f32) -> &mut Self {
        self.d.push('M');
        self.pt(x, y);
        self
    }
    fn l(&mut self, x: f32, y: f32) -> &mut Self {
        self.d.push('L');
        self.pt(x, y);
        self
    }
    fn q(&mut self, x1: f32, y1: f32, x: f32, y: f32) -> &mut Self {
        self.d.push('Q');
        self.pt(x1, y1);
        self.pt(x, y);
        self
    }
    fn c(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) -> &mut Self {
        self.d.push('C');
        self.pt(x1, y1);
        self.pt(x2, y2);
        self.pt(x, y);
        self
    }
    /// 타원 호. sweep: 시계 방향(화면 기준)이면 true
    fn a(&mut self, rx: f32, ry: f32, large: bool, sweep: bool, x: f32, y: f32) -> &mut Self {
        let (rx, ry) = if self.map.swap() { (ry, rx) } else { (rx, ry) };
        let sweep = sweep != self.map.mirror();
        let _ = write!(
            self.d,
            "A{} {} 0 {} {} ",
            num(rx.max(0.01)),
            num(ry.max(0.01)),
            large as u8,
            sweep as u8
        );
        self.pt(x, y);
        self
    }
    fn z(&mut self) -> &mut Self {
        self.d.push_str("Z ");
        self
    }
    fn poly(&mut self, pts: &[(f32, f32)]) -> &mut Self {
        for (i, (x, y)) in pts.iter().enumerate() {
            if i == 0 {
                self.m(*x, *y);
            } else {
                self.l(*x, *y);
            }
        }
        self.z()
    }
    fn rect(&mut self, x: f32, y: f32, w: f32, h: f32) -> &mut Self {
        self.poly(&[(x, y), (x + w, y), (x + w, y + h), (x, y + h)])
    }
    fn rrect(&mut self, x: f32, y: f32, w: f32, h: f32, r: f32) -> &mut Self {
        let r = r.min(w / 2.0).min(h / 2.0).max(0.0);
        if r <= 0.01 {
            return self.rect(x, y, w, h);
        }
        self.m(x + r, y)
            .l(x + w - r, y)
            .a(r, r, false, true, x + w, y + r)
            .l(x + w, y + h - r)
            .a(r, r, false, true, x + w - r, y + h)
            .l(x + r, y + h)
            .a(r, r, false, true, x, y + h - r)
            .l(x, y + r)
            .a(r, r, false, true, x + r, y)
            .z()
    }
    fn ell(&mut self, cx: f32, cy: f32, rx: f32, ry: f32) -> &mut Self {
        self.m(cx - rx, cy)
            .a(rx, ry, false, true, cx + rx, cy)
            .a(rx, ry, false, true, cx - rx, cy)
            .z()
    }
    fn take(&mut self) -> String {
        std::mem::take(&mut self.d).trim_end().to_string()
    }
}

fn part(d: String, kind: PartKind) -> Part {
    Part {
        d,
        kind,
        evenodd: false,
        tip: None,
    }
}
fn eo(d: String) -> Part {
    Part {
        d,
        kind: PartKind::Fill,
        evenodd: true,
        tip: None,
    }
}
fn fill(p: &mut P) -> Part {
    part(p.take(), PartKind::Fill)
}

/// 타원 위 점 (각도: 도, 0 = 오른쪽, 시계 방향)
fn on(cx: f32, cy: f32, rx: f32, ry: f32, deg: f32) -> (f32, f32) {
    let t = deg * PI / 180.0;
    (cx + rx * t.cos(), cy + ry * t.sin())
}

fn regular(n: usize, w: f32, h: f32, start: f32) -> Vec<(f32, f32)> {
    (0..n)
        .map(|i| on(w / 2.0, h / 2.0, w / 2.0, h / 2.0, start + 360.0 * i as f32 / n as f32))
        .collect()
}

fn star_pts(n: usize, w: f32, h: f32, inner: f32) -> Vec<(f32, f32)> {
    (0..2 * n)
        .map(|i| {
            let r = if i % 2 == 0 { 1.0 } else { inner };
            on(w / 2.0, h / 2.0, w / 2.0 * r, h / 2.0 * r, -90.0 + 180.0 * i as f32 / n as f32)
        })
        .collect()
}

/// 조절값 i (없으면 기본값), [lo, hi] 로 자름
fn av(adj: &[f32], i: usize, d: f32, lo: f32, hi: f32) -> f32 {
    let v = adj.get(i).copied().filter(|v| v.is_finite()).unwrap_or(d);
    if lo <= hi { v.clamp(lo, hi) } else { lo }
}

fn hl(map: Map, i: usize, a: (f32, f32), b: (f32, f32), min: f32, max: f32) -> Handle {
    let (ax, ay) = map.ap(a.0, a.1);
    let (bx, by) = map.ap(b.0, b.1);
    Handle::L {
        i,
        a: [ax, ay],
        b: [bx, by],
        min,
        max,
    }
}

/// 도형 기본 조절값 (서식 창 초기값·되돌리기용)
pub fn defaults(kind: ShapeKind) -> Vec<f32> {
    // 기본값이 있는 도형만. geom() 은 같은 기본값을 쓴다
    geom_inner(kind, 100.0, 100.0, &[], true).1
}

/// 도형 경로. 사각형 등 모든 도형이 대상 (없으면 None: 알 수 없는 조합)
pub fn geom(kind: ShapeKind, w: f32, h: f32, adj: &[f32]) -> Geom {
    geom_inner(kind, w.max(1.0), h.max(1.0), adj, false).0
}

/// (도형, 기본 조절값). defaults_only 면 경로는 대충 만들어도 된다.
fn geom_inner(kind: ShapeKind, w: f32, h: f32, adj: &[f32], _defaults_only: bool) -> (Geom, Vec<f32>) {
    use ShapeKind as K;
    let s = w.min(h);
    let mut g = Geom::default();
    let mut p = P::new();
    let mut def: Vec<f32> = vec![];
    macro_rules! a {
        ($i:expr, $d:expr, $lo:expr, $hi:expr) => {{
            while def.len() <= $i {
                def.push(0.0);
            }
            def[$i] = $d;
            av(adj, $i, $d, $lo, $hi)
        }};
    }
    match kind {
        // ───────── 기본 도형 ─────────
        K::Rect => g.parts.push(fill(p.rect(0.0, 0.0, w, h))),
        K::RoundRect => {
            let r = a!(0, 0.1667, 0.0, 0.5) * s;
            g.parts.push(fill(p.rrect(0.0, 0.0, w, h, r)));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Snip1Rect => {
            let c = a!(0, 0.1667, 0.0, 0.5) * s;
            g.parts.push(fill(p.poly(&[(0.0, 0.0), (w - c, 0.0), (w, c), (w, h), (0.0, h)])));
            g.handles.push(hl(Map::Id, 0, (w, 0.0), (w - s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Snip2SameRect => {
            let c = a!(0, 0.1667, 0.0, 0.5) * s;
            g.parts
                .push(fill(p.poly(&[(c, 0.0), (w - c, 0.0), (w, c), (w, h), (0.0, h), (0.0, c)])));
            g.handles.push(hl(Map::Id, 0, (w, 0.0), (w - s * 0.5, 0.0), 0.0, 0.5));
        }
        K::SnipRoundRect => {
            let r = a!(0, 0.1667, 0.0, 0.5) * s;
            let c = a!(1, 0.1667, 0.0, 0.5) * s;
            p.m(r, 0.0)
                .l(w - c, 0.0)
                .l(w, c)
                .l(w, h)
                .l(0.0, h)
                .l(0.0, r)
                .a(r, r, false, true, r, 0.0)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 1, (w, 0.0), (w - s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Round1Rect => {
            let r = a!(0, 0.1667, 0.0, 0.5) * s;
            p.m(0.0, 0.0).l(w - r, 0.0).a(r, r, false, true, w, r).l(w, h).l(0.0, h).z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (w, 0.0), (w - s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Round2SameRect => {
            let r = a!(0, 0.1667, 0.0, 0.5) * s;
            p.m(r, 0.0)
                .l(w - r, 0.0)
                .a(r, r, false, true, w, r)
                .l(w, h)
                .l(0.0, h)
                .l(0.0, r)
                .a(r, r, false, true, r, 0.0)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (w, 0.0), (w - s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Round2DiagRect => {
            let r = a!(0, 0.1667, 0.0, 0.5) * s;
            p.m(r, 0.0)
                .l(w, 0.0)
                .l(w, h - r)
                .a(r, r, false, true, w - r, h)
                .l(0.0, h)
                .l(0.0, r)
                .a(r, r, false, true, r, 0.0)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Ellipse => g.parts.push(fill(p.ell(w / 2.0, h / 2.0, w / 2.0, h / 2.0))),
        K::Triangle => {
            let x = a!(0, 0.5, 0.0, 1.0) * w;
            g.parts.push(fill(p.poly(&[(x, 0.0), (w, h), (0.0, h)])));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (w, 0.0), 0.0, 1.0));
        }
        K::RightTriangle => g.parts.push(fill(p.poly(&[(0.0, 0.0), (w, h), (0.0, h)]))),
        K::Parallelogram => {
            let o = a!(0, 0.25, 0.0, 1.0) * s.min(w);
            g.parts.push(fill(p.poly(&[(o, 0.0), (w, 0.0), (w - o, h), (0.0, h)])));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s.min(w), 0.0), 0.0, 1.0));
        }
        K::Trapezoid => {
            let o = a!(0, 0.25, 0.0, 0.5) * w;
            g.parts.push(fill(p.poly(&[(o, 0.0), (w - o, 0.0), (w, h), (0.0, h)])));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (w * 0.5, 0.0), 0.0, 0.5));
        }
        K::Diamond => g
            .parts
            .push(fill(p.poly(&[(w / 2.0, 0.0), (w, h / 2.0), (w / 2.0, h), (0.0, h / 2.0)]))),
        K::Pentagon => g.parts.push(fill(
            p.poly(
                &regular(5, w, h * 1.1, -90.0)
                    .iter()
                    .map(|(x, y)| (*x, (*y).min(h)))
                    .collect::<Vec<_>>(),
            ),
        )),
        K::Hexagon => {
            let o = a!(0, 0.25, 0.0, 0.5) * w;
            g.parts.push(fill(p.poly(&[
                (o, 0.0),
                (w - o, 0.0),
                (w, h / 2.0),
                (w - o, h),
                (o, h),
                (0.0, h / 2.0),
            ])));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (w * 0.5, 0.0), 0.0, 0.5));
        }
        K::Heptagon => g.parts.push(fill(p.poly(&regular(7, w, h, -90.0)))),
        K::Octagon => {
            let c = a!(0, 0.2929, 0.0, 0.5) * s;
            g.parts.push(fill(p.poly(&[
                (c, 0.0),
                (w - c, 0.0),
                (w, c),
                (w, h - c),
                (w - c, h),
                (c, h),
                (0.0, h - c),
                (0.0, c),
            ])));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Decagon => g.parts.push(fill(p.poly(&regular(10, w, h, 0.0)))),
        K::Dodecagon => g.parts.push(fill(p.poly(&regular(12, w, h, 15.0)))),
        K::Pie | K::Chord => {
            let pie = kind == K::Pie;
            let a1 = a!(0, if pie { 0.0 } else { 45.0 }, -360.0, 360.0);
            let a2 = a!(1, 270.0, -360.0, 360.0);
            let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w / 2.0, h / 2.0);
            let sweep = (a2 - a1).rem_euclid(360.0);
            let (x1, y1) = on(cx, cy, rx, ry, a1);
            let (x2, y2) = on(cx, cy, rx, ry, a1 + sweep);
            if pie {
                p.m(cx, cy).l(x1, y1);
            } else {
                p.m(x1, y1);
            }
            p.a(rx, ry, sweep > 180.0, true, x2, y2).z();
            g.parts.push(fill(&mut p));
            g.handles.push(Handle::A { i: 0, c: [cx, cy], rx, ry });
            g.handles.push(Handle::A { i: 1, c: [cx, cy], rx, ry });
        }
        K::Teardrop => {
            let k = a!(0, 1.0, 0.0, 2.0);
            let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w / 2.0, h / 2.0);
            let tx = cx + rx * k;
            let ty = cy - ry * k;
            p.m(0.0, cy)
                .a(rx, ry, false, true, cx, 0.0)
                .q(cx + rx * 0.55 * k.max(0.01), 0.0, tx, ty)
                .q(w, cy - ry * 0.55 * k, w, cy)
                .a(rx, ry, false, true, cx, h)
                .a(rx, ry, false, true, 0.0, cy)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (cx, cy), (w, 0.0), 0.0, 2.0));
        }
        K::Frame => {
            let t = a!(0, 0.125, 0.0, 0.5) * s;
            p.rect(0.0, 0.0, w, h).rect(t, t, w - 2.0 * t, h - 2.0 * t);
            g.parts.push(eo(p.take()));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
        }
        K::HalfFrame => {
            let t1 = a!(0, 0.3333, 0.0, 0.5) * s;
            let t2 = a!(1, 0.3333, 0.0, 0.5) * s;
            let ex = w - t1 * w / h.max(1.0);
            let ey = h - t2 * h / w.max(1.0);
            g.parts.push(fill(p.poly(&[
                (0.0, 0.0),
                (w, 0.0),
                (ex.max(t2), t1),
                (t2, t1),
                (t2, ey.max(t1)),
                (0.0, h),
            ])));
            g.handles.push(hl(Map::Id, 0, (w, 0.0), (w, s * 0.5), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 1, (0.0, h), (s * 0.5, h), 0.0, 0.5));
        }
        K::Corner => {
            let t1 = a!(0, 0.5, 0.0, 1.0) * s;
            let t2 = a!(1, 0.5, 0.0, 1.0) * s;
            g.parts
                .push(fill(p.poly(&[(0.0, 0.0), (t2, 0.0), (t2, h - t1), (w, h - t1), (w, h), (0.0, h)])));
            g.handles.push(hl(Map::Id, 0, (w, h), (w, h - s), 0.0, 1.0));
            g.handles.push(hl(Map::Id, 1, (0.0, 0.0), (s, 0.0), 0.0, 1.0));
        }
        K::DiagStripe => {
            let t = a!(0, 0.5, 0.0, 1.0);
            g.parts.push(fill(p.poly(&[(0.0, h * t), (w * t, 0.0), (w, 0.0), (0.0, h)])));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (0.0, h), 0.0, 1.0));
        }
        K::Plus | K::MathPlus => {
            let t = a!(0, if kind == K::Plus { 0.25 } else { 0.2 }, 0.0, 0.5) * s;
            let inset = if kind == K::MathPlus { s * 0.1 } else { 0.0 };
            let hx = if kind == K::Plus { t } else { (w - t) / 2.0 };
            let hy = if kind == K::Plus { t } else { (h - t) / 2.0 };
            let (l, r, tp, b) = (hx, w - hx, hy, h - hy);
            let (lo, ro, to, bo) = (inset, w - inset, inset, h - inset);
            g.parts.push(fill(p.poly(&[
                (l, to),
                (r, to),
                (r, tp),
                (ro, tp),
                (ro, b),
                (r, b),
                (r, bo),
                (l, bo),
                (l, b),
                (lo, b),
                (lo, tp),
                (l, tp),
            ])));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Plaque => {
            let r = a!(0, 0.1667, 0.0, 0.5) * s;
            p.m(r, 0.0)
                .l(w - r, 0.0)
                .a(r, r, false, false, w, r)
                .l(w, h - r)
                .a(r, r, false, false, w - r, h)
                .l(r, h)
                .a(r, r, false, false, 0.0, h - r)
                .l(0.0, r)
                .a(r, r, false, false, r, 0.0)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Can | K::MagneticDisk => {
            let e = if kind == K::Can { a!(0, 0.25, 0.0, 0.5) * s } else { h * 0.2 };
            let ry = e / 2.0;
            p.m(0.0, ry)
                .a(w / 2.0, ry, false, false, w, ry)
                .l(w, h - ry)
                .a(w / 2.0, ry, false, true, 0.0, h - ry)
                .z();
            g.parts.push(fill(&mut p));
            g.parts.push(part(p.ell(w / 2.0, ry, w / 2.0, ry).take(), PartKind::Shade(0.25)));
            if kind == K::Can {
                g.handles.push(hl(Map::Id, 0, (w / 2.0, 0.0), (w / 2.0, s * 0.5), 0.0, 0.5));
            }
        }
        K::Cube => {
            let d = a!(0, 0.25, 0.0, 1.0) * s;
            g.parts.push(fill(p.rect(0.0, d, w - d, h - d)));
            g.parts.push(part(
                p.poly(&[(0.0, d), (d, 0.0), (w, 0.0), (w - d, d)]).take(),
                PartKind::Shade(0.25),
            ));
            g.parts.push(part(
                p.poly(&[(w - d, d), (w, 0.0), (w, h - d), (w - d, h)]).take(),
                PartKind::Shade(-0.2),
            ));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (0.0, s), 0.0, 1.0));
        }
        K::Bevel => {
            let t = a!(0, 0.125, 0.0, 0.5) * s;
            g.parts.push(fill(p.rect(t, t, w - 2.0 * t, h - 2.0 * t)));
            g.parts.push(part(
                p.poly(&[(0.0, 0.0), (w, 0.0), (w - t, t), (t, t)]).take(),
                PartKind::Shade(0.3),
            ));
            g.parts.push(part(
                p.poly(&[(w, 0.0), (w, h), (w - t, h - t), (w - t, t)]).take(),
                PartKind::Shade(-0.15),
            ));
            g.parts.push(part(
                p.poly(&[(0.0, h), (t, h - t), (w - t, h - t), (w, h)]).take(),
                PartKind::Shade(-0.3),
            ));
            g.parts.push(part(
                p.poly(&[(0.0, 0.0), (t, t), (t, h - t), (0.0, h)]).take(),
                PartKind::Shade(0.15),
            ));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (s * 0.5, 0.0), 0.0, 0.5));
        }
        K::Donut | K::NoSmoking => {
            let t = a!(0, if kind == K::Donut { 0.25 } else { 0.18 }, 0.0, 0.5) * s;
            let (cx, cy) = (w / 2.0, h / 2.0);
            p.ell(cx, cy, w / 2.0, h / 2.0).ell(cx, cy, w / 2.0 - t, h / 2.0 - t);
            let mut d = p.take();
            if kind == K::NoSmoking {
                // 바깥 원에서 안쪽 반원 두 개를 뺀다 (가운데 띠가 남음)
                let (rx, ry) = (w / 2.0 - t, h / 2.0 - t);
                let off = ((t / 2.0) / rx.min(ry).max(0.01)).min(1.0).asin() * 180.0 / PI;
                let mut q = P::new();
                q.ell(cx, cy, w / 2.0, h / 2.0);
                for a0 in [45.0f32, 225.0] {
                    let (x1, y1) = on(cx, cy, rx, ry, a0 + off);
                    let (x2, y2) = on(cx, cy, rx, ry, a0 + 180.0 - off);
                    q.m(x1, y1).a(rx, ry, false, true, x2, y2).z();
                }
                d = q.take();
            }
            g.parts.push(eo(d));
            g.handles.push(hl(Map::Id, 0, (0.0, cy), (s * 0.5, cy), 0.0, 0.5));
        }
        K::BlockArc => {
            let a1 = a!(0, 180.0, -360.0, 360.0);
            let a2 = a!(1, 0.0, -360.0, 360.0);
            let t = a!(2, 0.25, 0.0, 0.5) * s;
            let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w / 2.0, h / 2.0);
            let sw = (a2 - a1).rem_euclid(360.0);
            let (ix, iy) = (rx - t, ry - t);
            let (x1, y1) = on(cx, cy, rx, ry, a1);
            let (x2, y2) = on(cx, cy, rx, ry, a1 + sw);
            let (x3, y3) = on(cx, cy, ix, iy, a1 + sw);
            let (x4, y4) = on(cx, cy, ix, iy, a1);
            p.m(x1, y1)
                .a(rx, ry, sw > 180.0, true, x2, y2)
                .l(x3, y3)
                .a(ix, iy, sw > 180.0, false, x4, y4)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(Handle::A { i: 0, c: [cx, cy], rx, ry });
            g.handles.push(Handle::A { i: 1, c: [cx, cy], rx, ry });
            g.handles.push(hl(Map::Id, 2, (0.0, cy), (s * 0.5, cy), 0.0, 0.5));
        }
        K::FoldedCorner => {
            let f = a!(0, 0.1667, 0.0, 0.5) * s;
            g.parts
                .push(fill(p.poly(&[(0.0, 0.0), (w, 0.0), (w, h - f), (w - f, h), (0.0, h)])));
            g.parts.push(part(
                p.poly(&[(w, h - f), (w - f * 0.8, h - f * 0.8), (w - f, h)]).take(),
                PartKind::Shade(-0.25),
            ));
            g.handles.push(hl(Map::Id, 0, (w, h), (w - s * 0.5, h), 0.0, 0.5));
        }
        K::SmileyFace => {
            let k = a!(0, 0.05, -0.05, 0.05);
            g.parts.push(fill(p.ell(w / 2.0, h / 2.0, w / 2.0, h / 2.0)));
            let er = s * 0.06;
            p.ell(w * 0.34, h * 0.36, er, er).ell(w * 0.66, h * 0.36, er, er);
            g.parts.push(part(p.take(), PartKind::Shade(-0.35)));
            let my = h * 0.68;
            p.m(w * 0.28, my - k * h).q(w / 2.0, my + k * h * 3.0, w * 0.72, my - k * h);
            g.parts.push(part(p.take(), PartKind::IconLine(0.04)));
            g.handles.push(hl(
                Map::Id,
                0,
                (w / 2.0, my - 0.05 * h * 2.0),
                (w / 2.0, my + 0.05 * h * 2.0),
                -0.05,
                0.05,
            ));
        }
        K::Heart => {
            p.m(w * 0.5, h * 0.22)
                .c(w * 0.5, h * 0.1, w * 0.38, 0.0, w * 0.24, 0.0)
                .c(w * 0.1, 0.0, 0.0, h * 0.12, 0.0, h * 0.28)
                .c(0.0, h * 0.55, w * 0.3, h * 0.75, w * 0.5, h)
                .c(w * 0.7, h * 0.75, w, h * 0.55, w, h * 0.28)
                .c(w, h * 0.12, w * 0.9, 0.0, w * 0.76, 0.0)
                .c(w * 0.62, 0.0, w * 0.5, h * 0.1, w * 0.5, h * 0.22)
                .z();
            g.parts.push(fill(&mut p));
        }
        K::LightningBolt => {
            let pts = [
                (0.39, 0.0),
                (0.62, 0.0),
                (0.52, 0.33),
                (0.76, 0.3),
                (0.47, 0.62),
                (0.62, 0.6),
                (0.2, 1.0),
                (0.33, 0.68),
                (0.17, 0.7),
                (0.36, 0.42),
                (0.2, 0.44),
            ];
            g.parts
                .push(fill(p.poly(&pts.iter().map(|(x, y)| (x * w, y * h)).collect::<Vec<_>>())));
        }
        K::Sun => {
            let r = a!(0, 0.25, 0.1, 0.4);
            let (cx, cy) = (w / 2.0, h / 2.0);
            g.parts.push(fill(p.ell(cx, cy, w * r, h * r)));
            for i in 0..8 {
                let ang = i as f32 * 45.0;
                let base = r + 0.07;
                let (tx, ty) = on(cx, cy, w / 2.0, h / 2.0, ang);
                let (b1x, b1y) = on(cx, cy, w * base, h * base, ang - 12.0);
                let (b2x, b2y) = on(cx, cy, w * base, h * base, ang + 12.0);
                p.poly(&[(tx, ty), (b1x, b1y), (b2x, b2y)]);
            }
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (cx - w * 0.1, cy), (cx - w * 0.4, cy), 0.1, 0.4));
        }
        K::Moon => {
            let t = a!(0, 0.5, 0.05, 0.95);
            let ix = w * t;
            p.m(w, 0.0)
                .a(w, h / 2.0, false, false, w, h)
                .a(w - ix, h / 2.0, false, true, w, 0.0)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (0.0, h / 2.0), (w, h / 2.0), 0.0, 1.0));
        }
        K::Cloud => g.parts.push(fill(&mut cloud(w, h))),
        K::Arc => {
            let a1 = a!(0, 270.0, -360.0, 360.0);
            let a2 = a!(1, 0.0, -360.0, 360.0);
            let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w / 2.0, h / 2.0);
            let sw = (a2 - a1).rem_euclid(360.0);
            let (x1, y1) = on(cx, cy, rx, ry, a1);
            let (x2, y2) = on(cx, cy, rx, ry, a1 + sw);
            p.m(x1, y1).a(rx, ry, sw > 180.0, true, x2, y2);
            g.parts.push(part(p.take(), PartKind::Stroke));
            g.handles.push(Handle::A { i: 0, c: [cx, cy], rx, ry });
            g.handles.push(Handle::A { i: 1, c: [cx, cy], rx, ry });
        }
        K::BracketPair | K::BracePair => {
            let brace = kind == K::BracePair;
            let r = if brace { a!(0, 0.0833, 0.0, 0.25) } else { a!(0, 0.1667, 0.0, 0.5) } * s;
            if brace {
                // 왼쪽 { : 끝(xo) → 기둥(xi) → 뾰족점(x0)
                let mid = h / 2.0;
                for (x0, dir) in [(0.0f32, 1.0f32), (w, -1.0)] {
                    let (xi, xo) = (x0 + dir * r, x0 + dir * 2.0 * r);
                    p.m(xo, 0.0)
                        .q(xi, 0.0, xi, r)
                        .l(xi, mid - r)
                        .q(xi, mid, x0, mid)
                        .q(xi, mid, xi, mid + r)
                        .l(xi, h - r)
                        .q(xi, h, xo, h);
                }
            } else {
                p.m(r, 0.0).a(r, r, false, false, 0.0, r).l(0.0, h - r).a(r, r, false, false, r, h);
                p.m(w - r, 0.0)
                    .a(r, r, false, true, w, r)
                    .l(w, h - r)
                    .a(r, r, false, true, w - r, h);
            }
            g.parts.push(fill_open(&mut p));
            let max = if brace { 0.25 } else { 0.5 };
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (0.0, s * max), 0.0, max));
        }
        K::LeftBracket | K::RightBracket | K::LeftBrace | K::RightBrace => {
            // 왼쪽 모양으로 그리고 오른쪽은 좌우 뒤집기. 곡선은 요소 너비 전체를 쓴다
            let map = if matches!(kind, K::RightBracket | K::RightBrace) {
                Map::Mx(w)
            } else {
                Map::Id
            };
            let mut q = P::with(map);
            if matches!(kind, K::LeftBracket | K::RightBracket) {
                let r = a!(0, 0.0833, 0.0, 0.5) * h;
                q.m(w, 0.0).a(w, r, false, false, 0.0, r).l(0.0, h - r).a(w, r, false, false, w, h);
                g.parts.push(fill_open(&mut q));
                g.handles.push(hl(map, 0, (0.0, 0.0), (0.0, h * 0.5), 0.0, 0.5));
            } else {
                let r = a!(0, 0.0833, 0.0, 0.25) * h;
                let mid = a!(1, 0.5, 0.0, 1.0) * h;
                let xi = w / 2.0;
                q.m(w, 0.0)
                    .q(xi, 0.0, xi, r.min(mid))
                    .l(xi, (mid - r).max(r.min(mid)))
                    .q(xi, mid, 0.0, mid)
                    .q(xi, mid, xi, (mid + r).min(h - r))
                    .l(xi, (h - r).max(mid))
                    .q(xi, h, w, h);
                g.parts.push(fill_open(&mut q));
                g.handles.push(hl(map, 0, (w, 0.0), (w, h * 0.25), 0.0, 0.25));
                g.handles.push(hl(map, 1, (0.0, 0.0), (0.0, h), 0.0, 1.0));
            }
        }

        // ───────── 선 ─────────
        K::Line => {
            p.m(0.0, h / 2.0).l(w, h / 2.0);
            g.parts.push(part(p.take(), PartKind::Stroke));
        }
        K::StraightLine | K::LineArrow | K::LineDoubleArrow => {
            p.m(0.0, 0.0).l(w, h);
            g.parts.push(part(p.take(), PartKind::Stroke));
            if kind != K::StraightLine {
                g.parts.push(head((w, h), (0.0, 0.0)));
            }
            if kind == K::LineDoubleArrow {
                g.parts.push(head((0.0, 0.0), (w, h)));
            }
        }
        K::ElbowConnector | K::ElbowArrow | K::ElbowDoubleArrow => {
            let x = a!(0, 0.5, -1.0, 2.0) * w;
            p.m(0.0, 0.0).l(x, 0.0).l(x, h).l(w, h);
            g.parts.push(part(p.take(), PartKind::Stroke));
            if kind != K::ElbowConnector {
                g.parts.push(head((w, h), (x, h)));
            }
            if kind == K::ElbowDoubleArrow {
                g.parts.push(head((0.0, 0.0), (x, 0.0)));
            }
            g.handles.push(hl(Map::Id, 0, (0.0, h / 2.0), (w, h / 2.0), 0.0, 1.0));
        }
        K::CurvedConnector | K::CurvedArrow | K::CurvedDoubleArrow => {
            let x = a!(0, 0.5, -1.0, 2.0) * w;
            p.m(0.0, 0.0).c(x, 0.0, x, h, w, h);
            g.parts.push(part(p.take(), PartKind::Stroke));
            if kind != K::CurvedConnector {
                g.parts.push(head((w, h), (x, h)));
            }
            if kind == K::CurvedDoubleArrow {
                g.parts.push(head((0.0, 0.0), (x, 0.0)));
            }
            g.handles.push(hl(Map::Id, 0, (0.0, h / 2.0), (w, h / 2.0), 0.0, 1.0));
        }

        // ───────── 화살표 ─────────
        K::ArrowRight | K::ArrowLeft | K::ArrowUp | K::ArrowDown => {
            let (map, lw, lh) = orient(kind, w, h);
            let ls = lw.min(lh);
            let t = a!(0, 0.5, 0.0, 1.0) * lh;
            let hd = a!(1, 0.5, 0.0, lw / ls) * ls;
            let (y1, y2) = ((lh - t) / 2.0, (lh + t) / 2.0);
            let mut q = P::with(map);
            q.poly(&[
                (0.0, y1),
                (lw - hd, y1),
                (lw - hd, 0.0),
                (lw, lh / 2.0),
                (lw - hd, lh),
                (lw - hd, y2),
                (0.0, y2),
            ]);
            g.parts.push(fill(&mut q));
            g.handles.push(hl(map, 0, (lw - hd, lh / 2.0), (lw - hd, 0.0), 0.0, 1.0));
            g.handles.push(hl(map, 1, (lw, 0.0), (0.0, 0.0), 0.0, lw / ls));
        }
        K::LeftRightArrow | K::UpDownArrow => {
            let map = if kind == K::UpDownArrow { Map::T } else { Map::Id };
            let (lw, lh) = if kind == K::UpDownArrow { (h, w) } else { (w, h) };
            let ls = lw.min(lh);
            let t = a!(0, 0.5, 0.0, 1.0) * lh;
            let hd = a!(1, 0.5, 0.0, lw / ls / 2.0) * ls;
            let (y1, y2) = ((lh - t) / 2.0, (lh + t) / 2.0);
            let mut q = P::with(map);
            q.poly(&[
                (0.0, lh / 2.0),
                (hd, 0.0),
                (hd, y1),
                (lw - hd, y1),
                (lw - hd, 0.0),
                (lw, lh / 2.0),
                (lw - hd, lh),
                (lw - hd, y2),
                (hd, y2),
                (hd, lh),
            ]);
            g.parts.push(fill(&mut q));
            g.handles.push(hl(map, 0, (lw - hd, lh / 2.0), (lw - hd, 0.0), 0.0, 1.0));
            g.handles.push(hl(map, 1, (lw, 0.0), (lw / 2.0, 0.0), 0.0, lw / ls / 2.0));
        }
        K::QuadArrow | K::LeftRightUpArrow => {
            let t = a!(0, 0.225, 0.0, 0.5) * s;
            let hw = a!(1, 0.225, 0.0, 0.5) * s;
            let hd = a!(2, 0.225, 0.0, 0.5) * s;
            let (cx, cy) = (w / 2.0, h / 2.0);
            let quad = kind == K::QuadArrow;
            let by = if quad { cy } else { h - hw };
            let mut pts = vec![
                (0.0, by),
                (hd, by - hw),
                (hd, by - t / 2.0),
                (cx - t / 2.0, by - t / 2.0),
                (cx - t / 2.0, hd),
                (cx - hw, hd),
                (cx, 0.0),
                (cx + hw, hd),
                (cx + t / 2.0, hd),
                (cx + t / 2.0, by - t / 2.0),
                (w - hd, by - t / 2.0),
                (w - hd, by - hw),
                (w, by),
                (w - hd, by + hw),
                (w - hd, by + t / 2.0),
            ];
            if quad {
                pts.extend([
                    (cx + t / 2.0, by + t / 2.0),
                    (cx + t / 2.0, h - hd),
                    (cx + hw, h - hd),
                    (cx, h),
                    (cx - hw, h - hd),
                    (cx - t / 2.0, h - hd),
                    (cx - t / 2.0, by + t / 2.0),
                ]);
            }
            pts.extend([(hd, by + t / 2.0), (hd, by + hw)]);
            g.parts.push(fill(p.poly(&pts)));
            g.handles.push(hl(Map::Id, 0, (cx, hd), (cx - s * 0.25, hd), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 1, (cx, hd), (cx - s * 0.5, hd), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 2, (cx, 0.0), (cx, s * 0.5), 0.0, 0.5));
        }
        K::BentArrow => {
            let t = a!(0, 0.25, 0.0, 0.5) * s;
            let hw = a!(1, 0.25, 0.0, 0.5) * s;
            let hd = a!(2, 0.25, 0.0, 0.5) * s;
            let r = a!(3, 0.4375, 0.0, 1.0) * s;
            let cy = hw; // 화살 가운데선
            let top = cy - t / 2.0;
            let ro = r.min(w - hd).max(t);
            let ri = (ro - t).max(0.0);
            p.m(0.0, h)
                .l(0.0, top + ro)
                .a(ro, ro, false, true, ro, top)
                .l(w - hd, top)
                .l(w - hd, cy - hw)
                .l(w, cy)
                .l(w - hd, cy + hw)
                .l(w - hd, top + t)
                .l(t + ri, top + t)
                .a(ri, ri, false, false, t, top + t + ri)
                .l(t, h)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (w - hd, cy), (w - hd, cy - s * 0.25), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 1, (w - hd, cy), (w - hd, cy - s * 0.5), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 2, (w, 0.0), (w - s * 0.5, 0.0), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 3, (0.0, top), (s, top), 0.0, 1.0));
        }
        K::UturnArrow => {
            let t = a!(0, 0.25, 0.0, 0.5) * s;
            let hw = a!(1, 0.25, 0.0, 0.5) * s;
            let hd = a!(2, 0.25, 0.0, 0.5) * s;
            let tail = a!(3, 0.75, 0.3, 1.0) * h;
            let rx = w / 2.0 - hw + t / 2.0;
            let ro = (w - 2.0 * hw + t) / 2.0;
            let ro = ro.max(t);
            let ri = (ro - t).max(0.0);
            let xr = 2.0 * ro; // 오른쪽 기둥 바깥
            let _ = rx;
            p.m(0.0, h)
                .l(0.0, ro)
                .a(ro, ro, false, true, xr, ro)
                .l(xr, tail - hd)
                .l(xr - t / 2.0 + hw, tail - hd)
                .l(xr - t / 2.0, tail)
                .l(xr - t / 2.0 - hw, tail - hd)
                .l(xr - t, tail - hd)
                .l(xr - t, ro)
                .a(ri, ri, false, false, t, ro)
                .l(t, h)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (0.0, h * 0.9), (s * 0.5, h * 0.9), 0.0, 0.5));
            g.handles.push(hl(
                Map::Id,
                1,
                (xr - t / 2.0, tail - hd),
                (xr - t / 2.0 + s * 0.5, tail - hd),
                0.0,
                0.5,
            ));
            g.handles
                .push(hl(Map::Id, 2, (xr - t / 2.0, tail), (xr - t / 2.0, tail - s * 0.5), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 3, (xr - t / 2.0, h * 0.3), (xr - t / 2.0, h), 0.3, 1.0));
        }
        K::LeftUpArrow | K::BentUpArrow => {
            let t = a!(0, 0.25, 0.0, 0.5) * s;
            let hw = a!(1, 0.25, 0.0, 0.5) * s;
            let hd = a!(2, 0.25, 0.0, 0.5) * s;
            let cx = w - hw;
            if kind == K::BentUpArrow {
                g.parts.push(fill(p.poly(&[
                    (0.0, h - t),
                    (cx - t / 2.0, h - t),
                    (cx - t / 2.0, hd),
                    (cx - hw, hd),
                    (cx, 0.0),
                    (w, hd),
                    (cx + t / 2.0, hd),
                    (cx + t / 2.0, h),
                    (0.0, h),
                ])));
            } else {
                let cy = h - hw;
                g.parts.push(fill(p.poly(&[
                    (0.0, cy),
                    (hd, cy - hw),
                    (hd, cy - t / 2.0),
                    (cx - t / 2.0, cy - t / 2.0),
                    (cx - t / 2.0, hd),
                    (cx - hw, hd),
                    (cx, 0.0),
                    (w, hd),
                    (cx + t / 2.0, hd),
                    (cx + t / 2.0, cy + t / 2.0),
                    (hd, cy + t / 2.0),
                    (hd, h),
                ])));
            }
            g.handles.push(hl(Map::Id, 0, (cx, hd), (cx - s * 0.25, hd), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 1, (cx, hd), (cx - s * 0.5, hd), 0.0, 0.5));
            g.handles.push(hl(Map::Id, 2, (cx, 0.0), (cx, s * 0.5), 0.0, 0.5));
        }
        K::CurvedRightArrow | K::CurvedLeftArrow | K::CurvedUpArrow | K::CurvedDownArrow => {
            // 기준: 왼쪽에 기대어 아래→위로 휘어 오른쪽을 가리키는 화살 (오른쪽 방향)
            let (map, lw, lh) = match kind {
                K::CurvedRightArrow => (Map::Id, w, h),
                K::CurvedLeftArrow => (Map::Mx(w), w, h),
                K::CurvedUpArrow => (Map::Tm(h), h, w),
                _ => (Map::T, h, w),
            };
            let t = a!(0, 0.25, 0.05, 0.5) * lh.min(lw);
            let hd = a!(1, 0.3, 0.05, 0.6) * lw;
            let hw = t * 0.9;
            let y0 = hw - t / 2.0; // 띠 위쪽
            let bx = lw - hd;
            let mut q = P::with(map);
            q.m(0.0, lh)
                .q(0.0, y0, bx, y0)
                .l(bx, 0.0)
                .l(lw, y0 + t / 2.0)
                .l(bx, y0 + t / 2.0 + hw)
                .l(bx, y0 + t)
                .q(t, y0 + t, t, lh)
                .z();
            g.parts.push(fill(&mut q));
            g.handles
                .push(hl(map, 0, (0.0, lh * 0.95), (lh.min(lw) * 0.5, lh * 0.95), 0.05, 0.5));
            g.handles
                .push(hl(map, 1, (lw, y0 + t / 2.0), (lw - lw * 0.6, y0 + t / 2.0), 0.0, 0.6));
        }
        K::StripedRightArrow | K::NotchedRightArrow => {
            let t = a!(0, 0.5, 0.0, 1.0) * h;
            let hd = a!(1, 0.5, 0.0, w / s) * s;
            let (y1, y2) = ((h - t) / 2.0, (h + t) / 2.0);
            if kind == K::StripedRightArrow {
                let u = s * 0.05;
                p.rect(0.0, y1, u, t).rect(2.0 * u, y1, 2.0 * u, t);
                p.poly(&[
                    (5.0 * u, y1),
                    (w - hd, y1),
                    (w - hd, 0.0),
                    (w, h / 2.0),
                    (w - hd, h),
                    (w - hd, y2),
                    (5.0 * u, y2),
                ]);
            } else {
                let n = t / 2.0 * 0.8;
                p.poly(&[
                    (0.0, y1),
                    (w - hd, y1),
                    (w - hd, 0.0),
                    (w, h / 2.0),
                    (w - hd, h),
                    (w - hd, y2),
                    (0.0, y2),
                    (n, h / 2.0),
                ]);
            }
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (w - hd, h / 2.0), (w - hd, 0.0), 0.0, 1.0));
            g.handles.push(hl(Map::Id, 1, (w, 0.0), (0.0, 0.0), 0.0, w / s));
        }
        K::HomePlate | K::Chevron => {
            let hd = a!(0, 0.5, 0.0, w / s) * s;
            if kind == K::HomePlate {
                g.parts
                    .push(fill(p.poly(&[(0.0, 0.0), (w - hd, 0.0), (w, h / 2.0), (w - hd, h), (0.0, h)])));
            } else {
                g.parts.push(fill(p.poly(&[
                    (0.0, 0.0),
                    (w - hd, 0.0),
                    (w, h / 2.0),
                    (w - hd, h),
                    (0.0, h),
                    (hd, h / 2.0),
                ])));
            }
            g.handles.push(hl(Map::Id, 0, (w, 0.0), (0.0, 0.0), 0.0, w / s));
        }
        K::RightArrowCallout | K::LeftArrowCallout | K::UpArrowCallout | K::DownArrowCallout => {
            let (map, lw, lh) = orient(
                match kind {
                    K::RightArrowCallout => K::ArrowRight,
                    K::LeftArrowCallout => K::ArrowLeft,
                    K::UpArrowCallout => K::ArrowUp,
                    _ => K::ArrowDown,
                },
                w,
                h,
            );
            let ls = lw.min(lh);
            let t = a!(0, 0.25, 0.0, 0.5) * ls;
            let hw = a!(1, 0.25, 0.0, 0.5) * ls;
            let hd = a!(2, 0.25, 0.0, 0.5) * ls;
            let bw = a!(3, 0.65, 0.1, 1.0) * lw;
            let bx = bw.min(lw - hd);
            let cy = lh / 2.0;
            let mut q = P::with(map);
            q.poly(&[
                (0.0, 0.0),
                (bx, 0.0),
                (bx, cy - t / 2.0),
                (lw - hd, cy - t / 2.0),
                (lw - hd, cy - hw),
                (lw, cy),
                (lw - hd, cy + hw),
                (lw - hd, cy + t / 2.0),
                (bx, cy + t / 2.0),
                (bx, lh),
                (0.0, lh),
            ]);
            g.parts.push(fill(&mut q));
            g.handles.push(hl(map, 0, (lw - hd, cy), (lw - hd, cy - ls * 0.25), 0.0, 0.5));
            g.handles.push(hl(map, 1, (lw - hd, cy), (lw - hd, cy - ls * 0.5), 0.0, 0.5));
            g.handles.push(hl(map, 2, (lw, cy), (lw - ls * 0.5, cy), 0.0, 0.5));
            g.handles.push(hl(map, 3, (lw * 0.1, lh), (lw, lh), 0.1, 1.0));
        }
        K::LeftRightArrowCallout | K::QuadArrowCallout => {
            let t = a!(0, 0.12, 0.0, 0.3) * s;
            let hw = a!(1, 0.12, 0.0, 0.3) * s;
            let hd = a!(2, 0.12, 0.0, 0.3) * s;
            let bm = a!(3, 0.3, 0.05, 0.45);
            let (cx, cy) = (w / 2.0, h / 2.0);
            let (bx0, bx1) = (cx - w * bm, cx + w * bm);
            let quad = kind == K::QuadArrowCallout;
            let (by0, by1) = if quad { (cy - h * bm, cy + h * bm) } else { (0.0, h) };
            let mut pts = vec![(bx0, by0)];
            if quad {
                pts.extend([
                    (cx - t / 2.0, by0),
                    (cx - t / 2.0, hd),
                    (cx - hw, hd),
                    (cx, 0.0),
                    (cx + hw, hd),
                    (cx + t / 2.0, hd),
                    (cx + t / 2.0, by0),
                ]);
            }
            pts.extend([
                (bx1, by0),
                (bx1, cy - t / 2.0),
                (w - hd, cy - t / 2.0),
                (w - hd, cy - hw),
                (w, cy),
                (w - hd, cy + hw),
                (w - hd, cy + t / 2.0),
                (bx1, cy + t / 2.0),
                (bx1, by1),
            ]);
            if quad {
                pts.extend([
                    (cx + t / 2.0, by1),
                    (cx + t / 2.0, h - hd),
                    (cx + hw, h - hd),
                    (cx, h),
                    (cx - hw, h - hd),
                    (cx - t / 2.0, h - hd),
                    (cx - t / 2.0, by1),
                ]);
            }
            pts.extend([
                (bx0, by1),
                (bx0, cy + t / 2.0),
                (hd, cy + t / 2.0),
                (hd, cy + hw),
                (0.0, cy),
                (hd, cy - hw),
                (hd, cy - t / 2.0),
                (bx0, cy - t / 2.0),
            ]);
            g.parts.push(fill(p.poly(&pts)));
            g.handles.push(hl(Map::Id, 0, (w - hd, cy), (w - hd, cy - s * 0.15), 0.0, 0.3));
            g.handles.push(hl(Map::Id, 1, (w - hd, cy), (w - hd, cy - s * 0.3), 0.0, 0.3));
            g.handles.push(hl(Map::Id, 2, (w, cy), (w - s * 0.3, cy), 0.0, 0.3));
            g.handles.push(hl(
                Map::Id,
                3,
                (cx + w * 0.05, by0.min(h * 0.9)),
                (cx + w * 0.45, by0.min(h * 0.9)),
                0.05,
                0.45,
            ));
        }
        K::CircularArrow => {
            let t = a!(0, 0.15, 0.05, 0.3) * s;
            let a1 = a!(1, 180.0, -360.0, 360.0);
            let a2 = a!(2, 0.0, -360.0, 360.0);
            let (cx, cy) = (w / 2.0, h / 2.0);
            let (ro_x, ro_y) = (w / 2.0 - t * 0.5, h / 2.0 - t * 0.5);
            let (ri_x, ri_y) = (ro_x - t, ro_y - t);
            let sw = (a2 - a1).rem_euclid(360.0).max(10.0) - 8.0;
            let (x1, y1) = on(cx, cy, ro_x, ro_y, a1);
            let (x2, y2) = on(cx, cy, ro_x, ro_y, a1 + sw);
            let (x3, y3) = on(cx, cy, ri_x, ri_y, a1 + sw);
            let (x4, y4) = on(cx, cy, ri_x, ri_y, a1);
            let (mx, my) = (ro_x - t / 2.0, ro_y - t / 2.0);
            let (o1x, o1y) = on(cx, cy, mx + t, my + t, a1 + sw);
            let (o2x, o2y) = on(cx, cy, mx - t, my - t, a1 + sw);
            let (tx, ty) = on(cx, cy, mx, my, a1 + sw + 12.0);
            p.m(x1, y1)
                .a(ro_x, ro_y, sw > 180.0, true, x2, y2)
                .l(o1x, o1y)
                .l(tx, ty)
                .l(o2x, o2y)
                .l(x3, y3)
                .a(ri_x, ri_y, sw > 180.0, false, x4, y4)
                .z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (cx, 0.0), (cx, s * 0.3), 0.0, 0.3));
            g.handles.push(Handle::A {
                i: 1,
                c: [cx, cy],
                rx: mx,
                ry: my,
            });
            g.handles.push(Handle::A {
                i: 2,
                c: [cx, cy],
                rx: mx,
                ry: my,
            });
        }

        // ───────── 설명선 ─────────
        K::SpeechBubble | K::WedgeRectCallout | K::WedgeRoundRectCallout | K::WedgeEllipseCallout | K::CloudCallout => {
            let tx = a!(0, -0.2083, -2.0, 2.0);
            let ty = a!(1, 0.625, -2.0, 2.0);
            let (px, py) = (w / 2.0 + tx * w, h / 2.0 + ty * h);
            match kind {
                K::WedgeEllipseCallout => {
                    let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w / 2.0, h / 2.0);
                    let ang = (py - cy).atan2((px - cx) * ry / rx.max(1.0)) * 180.0 / PI;
                    let (b1x, b1y) = on(cx, cy, rx, ry, ang + 12.0);
                    let (b2x, b2y) = on(cx, cy, rx, ry, ang - 12.0);
                    p.m(b1x, b1y).a(rx, ry, true, true, b2x, b2y).l(px, py).z();
                }
                K::CloudCallout => {
                    p = cloud(w, h);
                    for (k, r) in [(0.82, 0.03), (0.6, 0.05)] {
                        let (bx, by) = (w / 2.0 + (px - w / 2.0) * k, h / 2.0 + (py - h / 2.0) * k);
                        let _ = (bx, by);
                        p.ell(w / 2.0 + (px - w / 2.0) * k, h / 2.0 + (py - h / 2.0) * k, s * r * 1.6, s * r);
                    }
                    p.ell(px, py, s * 0.025, s * 0.02);
                }
                _ => {
                    let r = match kind {
                        K::WedgeRoundRectCallout | K::SpeechBubble => s * 0.1667,
                        _ => 0.0,
                    };
                    wedge_box(&mut p, w, h, r, px, py);
                }
            }
            g.parts.push(fill(&mut p));
            g.handles.push(Handle::Xy {
                ix: 0,
                iy: 1,
                o: [w / 2.0, h / 2.0],
                sx: w,
                sy: h,
                min: [-2.0, -2.0],
                max: [2.0, 2.0],
            });
        }
        K::LineCallout1 | K::LineCallout2 | K::LineCallout3 | K::AccentCallout1 | K::AccentCallout2 | K::AccentCallout3 => {
            let accent = matches!(kind, K::AccentCallout1 | K::AccentCallout2 | K::AccentCallout3);
            let n = match kind {
                K::LineCallout1 | K::AccentCallout1 => 1,
                K::LineCallout2 | K::AccentCallout2 => 2,
                _ => 3,
            };
            // 끝점(꼬리) = 조절값 0,1 (요소 비율). 꺾는 점들은 자동
            let ex = a!(0, -0.35, -2.0, 2.0) * w;
            let ey = a!(1, 1.3, -2.0, 2.0) * h;
            g.parts.push(part(
                p.rect(0.0, 0.0, w, h).take(),
                if accent { PartKind::FillOnly } else { PartKind::Fill },
            ));
            let sx = if accent { -s * 0.08 } else { 0.0 };
            let sy = h * 0.2;
            match n {
                1 => {
                    p.m(sx, sy).l(ex, ey);
                }
                2 => {
                    p.m(sx, sy).l(sx - s * 0.15, sy).l(ex, ey);
                }
                _ => {
                    p.m(sx, sy).l(sx - s * 0.15, sy).l(sx - s * 0.15, (sy + ey) / 2.0).l(ex, ey);
                }
            }
            if accent {
                p.m(-s * 0.04, 0.0).l(-s * 0.04, h);
            }
            g.parts.push(part(p.take(), PartKind::Stroke));
            g.handles.push(Handle::Xy {
                ix: 0,
                iy: 1,
                o: [0.0, 0.0],
                sx: w,
                sy: h,
                min: [-2.0, -2.0],
                max: [2.0, 2.0],
            });
        }

        // ───────── 기호 ─────────
        K::MathMinus => {
            let t = a!(0, 0.2, 0.0, 0.6) * h;
            g.parts.push(fill(p.rect(s * 0.1, (h - t) / 2.0, w - s * 0.2, t)));
            g.handles
                .push(hl(Map::Id, 0, (w / 2.0, h / 2.0), (w / 2.0, h / 2.0 - h * 0.3), 0.0, 0.6));
        }
        K::MathMultiply => {
            let t = a!(0, 0.2, 0.0, 0.4) * s;
            let (cx, cy) = (w / 2.0, h / 2.0);
            let r = s * 0.42;
            let k = t / 2.0 / 2f32.sqrt();
            let d = r / 2f32.sqrt();
            let mut pts = vec![];
            for i in 0..4 {
                // 각 팔: 대각 방향 i·90+45
                let (ux, uy) = on(0.0, 0.0, 1.0, 1.0, 45.0 + 90.0 * i as f32);
                let (vx, vy) = (-uy, ux);
                let tip = (cx + ux * d * 2f32.sqrt(), cy + uy * d * 2f32.sqrt());
                pts.push((tip.0 - vx * t / 2.0, tip.1 - vy * t / 2.0));
                pts.push((tip.0 + vx * t / 2.0, tip.1 + vy * t / 2.0));
                let (nx, ny) = on(0.0, 0.0, 1.0, 1.0, 90.0 * (i + 1) as f32);
                pts.push((cx + nx * k * 2.0, cy + ny * k * 2.0));
            }
            g.parts.push(fill(p.poly(&pts)));
            g.handles.push(hl(Map::Id, 0, (cx, cy), (cx, cy - s * 0.2), 0.0, 0.4));
        }
        K::MathDivide => {
            let t = a!(0, 0.15, 0.0, 0.3) * h;
            let (cx, cy) = (w / 2.0, h / 2.0);
            p.rect(s * 0.1, cy - t / 2.0, w - s * 0.2, t);
            let r = t * 0.85;
            p.ell(cx, cy - t * 1.8, r, r).ell(cx, cy + t * 1.8, r, r);
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (s * 0.1, cy), (s * 0.1, cy - h * 0.15), 0.0, 0.3));
        }
        K::MathEqual | K::MathNotEqual => {
            let t = a!(0, 0.18, 0.0, 0.3) * h;
            let gap = a!(1, 0.12, 0.0, 0.3) * h;
            let (x0, x1) = (s * 0.1, w - s * 0.1);
            let cy = h / 2.0;
            p.rect(x0, cy - gap / 2.0 - t, x1 - x0, t).rect(x0, cy + gap / 2.0, x1 - x0, t);
            if kind == K::MathNotEqual {
                let k = t * 0.5;
                p.poly(&[
                    (w * 0.62 - k, h * 0.08),
                    (w * 0.62 + k, h * 0.08),
                    (w * 0.38 + k, h * 0.92),
                    (w * 0.38 - k, h * 0.92),
                ]);
            }
            g.parts.push(fill(&mut p));
            g.handles
                .push(hl(Map::Id, 0, (x0, cy - gap / 2.0), (x0, cy - gap / 2.0 - h * 0.3), 0.0, 0.3));
            g.handles.push(hl(Map::Id, 1, (x1, cy), (x1, cy + h * 0.15), 0.0, 0.3));
        }

        // ───────── 순서도 ─────────
        K::FlowProcess => g.parts.push(fill(p.rect(0.0, 0.0, w, h))),
        K::FlowAlternateProcess => g.parts.push(fill(p.rrect(0.0, 0.0, w, h, s / 6.0))),
        K::FlowDecision => g
            .parts
            .push(fill(p.poly(&[(w / 2.0, 0.0), (w, h / 2.0), (w / 2.0, h), (0.0, h / 2.0)]))),
        K::FlowData => g.parts.push(fill(p.poly(&[(w / 5.0, 0.0), (w, 0.0), (w * 0.8, h), (0.0, h)]))),
        K::FlowPredefined => {
            g.parts.push(fill(p.rect(0.0, 0.0, w, h)));
            p.m(w / 8.0, 0.0).l(w / 8.0, h).m(w * 7.0 / 8.0, 0.0).l(w * 7.0 / 8.0, h);
            g.parts.push(part(p.take(), PartKind::Stroke));
        }
        K::FlowInternalStorage => {
            g.parts.push(fill(p.rect(0.0, 0.0, w, h)));
            p.m(w / 8.0, 0.0).l(w / 8.0, h).m(0.0, h / 8.0).l(w, h / 8.0);
            g.parts.push(part(p.take(), PartKind::Stroke));
        }
        K::FlowDocument => g.parts.push(fill(&mut doc_shape(0.0, 0.0, w, h))),
        K::FlowMultidocument => {
            let o = s * 0.08;
            let (dw, dh) = (w - 2.0 * o, h - 2.0 * o);
            for k in [2.0, 1.0, 0.0] {
                g.parts.push(fill(&mut doc_shape(o * k, o * (2.0 - k), dw, dh)));
            }
        }
        K::FlowTerminator => g.parts.push(fill(p.rrect(0.0, 0.0, w, h, h / 2.0))),
        K::FlowPreparation => g.parts.push(fill(p.poly(&[
            (w / 5.0, 0.0),
            (w * 0.8, 0.0),
            (w, h / 2.0),
            (w * 0.8, h),
            (w / 5.0, h),
            (0.0, h / 2.0),
        ]))),
        K::FlowManualInput => g.parts.push(fill(p.poly(&[(0.0, h / 5.0), (w, 0.0), (w, h), (0.0, h)]))),
        K::FlowManualOperation => g.parts.push(fill(p.poly(&[(0.0, 0.0), (w, 0.0), (w * 0.8, h), (w / 5.0, h)]))),
        K::FlowConnector => g.parts.push(fill(p.ell(w / 2.0, h / 2.0, w / 2.0, h / 2.0))),
        K::FlowOffpage => g
            .parts
            .push(fill(p.poly(&[(0.0, 0.0), (w, 0.0), (w, h * 0.8), (w / 2.0, h), (0.0, h * 0.8)]))),
        K::FlowCard => g
            .parts
            .push(fill(p.poly(&[(w / 5.0, 0.0), (w, 0.0), (w, h), (0.0, h), (0.0, h / 5.0)]))),
        K::FlowPunchedTape => {
            let a = h / 10.0;
            p.m(0.0, a)
                .q(w / 4.0, -a, w / 2.0, a)
                .q(w * 0.75, 3.0 * a, w, a)
                .l(w, h - a)
                .q(w * 0.75, h - 3.0 * a, w / 2.0, h - a)
                .q(w / 4.0, h + a, 0.0, h - a)
                .z();
            g.parts.push(fill(&mut p));
        }
        K::FlowSummingJunction | K::FlowOr => {
            let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w / 2.0, h / 2.0);
            g.parts.push(fill(p.ell(cx, cy, rx, ry)));
            if kind == K::FlowOr {
                p.m(cx, 0.0).l(cx, h).m(0.0, cy).l(w, cy);
            } else {
                let (x1, y1) = on(cx, cy, rx, ry, 225.0);
                let (x2, y2) = on(cx, cy, rx, ry, 45.0);
                let (x3, y3) = on(cx, cy, rx, ry, 315.0);
                let (x4, y4) = on(cx, cy, rx, ry, 135.0);
                p.m(x1, y1).l(x2, y2).m(x3, y3).l(x4, y4);
            }
            g.parts.push(part(p.take(), PartKind::Stroke));
        }
        K::FlowCollate => g.parts.push(fill(p.poly(&[
            (0.0, 0.0),
            (w, 0.0),
            (w / 2.0, h / 2.0),
            (w, h),
            (0.0, h),
            (w / 2.0, h / 2.0),
        ]))),
        K::FlowSort => {
            g.parts
                .push(fill(p.poly(&[(w / 2.0, 0.0), (w, h / 2.0), (w / 2.0, h), (0.0, h / 2.0)])));
            p.m(0.0, h / 2.0).l(w, h / 2.0);
            g.parts.push(part(p.take(), PartKind::Stroke));
        }
        K::FlowExtract => g.parts.push(fill(p.poly(&[(w / 2.0, 0.0), (w, h), (0.0, h)]))),
        K::FlowMerge => g.parts.push(fill(p.poly(&[(0.0, 0.0), (w, 0.0), (w / 2.0, h)]))),
        K::FlowStoredData => {
            let k = w / 6.0;
            p.m(k, 0.0)
                .l(w, 0.0)
                .q(w - k * 1.2, h / 2.0, w, h)
                .l(k, h)
                .q(-k * 0.2, h / 2.0, k, 0.0)
                .z();
            g.parts.push(fill(&mut p));
        }
        K::FlowDelay => {
            p.m(0.0, 0.0)
                .l(w / 2.0, 0.0)
                .a(w / 2.0, h / 2.0, false, true, w / 2.0, h)
                .l(0.0, h)
                .z();
            g.parts.push(fill(&mut p));
        }
        K::FlowSequentialAccess => {
            let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w / 2.0, h / 2.0);
            let (x1, y1) = on(cx, cy, rx, ry, 45.0);
            p.m(w, h).l(cx, h).a(rx, ry, true, true, x1, y1).l(w, y1).z();
            g.parts.push(fill(&mut p));
        }
        K::FlowDirectAccess => {
            let e = w * 0.1;
            p.m(e, 0.0)
                .l(w - e, 0.0)
                .a(e, h / 2.0, false, true, w - e, h)
                .l(e, h)
                .a(e, h / 2.0, false, true, e, 0.0)
                .z();
            g.parts.push(fill(&mut p));
            p.m(w - e, 0.0).a(e, h / 2.0, false, false, w - e, h);
            g.parts.push(part(p.take(), PartKind::Stroke));
        }
        K::FlowDisplay => {
            let k = w / 6.0;
            p.m(0.0, h / 2.0)
                .l(k, 0.0)
                .l(w - k, 0.0)
                .a(k, h / 2.0, false, true, w - k, h)
                .l(k, h)
                .z();
            g.parts.push(fill(&mut p));
        }

        // ───────── 별 및 현수막 ─────────
        K::Explosion1 | K::Explosion2 => {
            let pts: &[(f32, f32)] = if kind == K::Explosion1 {
                &[
                    (0.5, 0.0),
                    (0.6, 0.24),
                    (0.84, 0.06),
                    (0.76, 0.32),
                    (1.0, 0.36),
                    (0.8, 0.52),
                    (0.96, 0.74),
                    (0.7, 0.68),
                    (0.66, 1.0),
                    (0.5, 0.74),
                    (0.3, 0.94),
                    (0.3, 0.7),
                    (0.04, 0.78),
                    (0.2, 0.56),
                    (0.0, 0.4),
                    (0.24, 0.34),
                    (0.14, 0.08),
                    (0.38, 0.22),
                ]
            } else {
                &[
                    (0.54, 0.0),
                    (0.62, 0.2),
                    (0.78, 0.1),
                    (0.76, 0.26),
                    (0.98, 0.22),
                    (0.84, 0.4),
                    (1.0, 0.52),
                    (0.84, 0.6),
                    (0.92, 0.82),
                    (0.7, 0.72),
                    (0.64, 0.96),
                    (0.52, 0.78),
                    (0.4, 1.0),
                    (0.34, 0.8),
                    (0.12, 0.9),
                    (0.2, 0.68),
                    (0.0, 0.62),
                    (0.16, 0.48),
                    (0.02, 0.3),
                    (0.24, 0.3),
                    (0.2, 0.08),
                    (0.4, 0.2),
                ]
            };
            g.parts
                .push(fill(p.poly(&pts.iter().map(|(x, y)| (x * w, y * h)).collect::<Vec<_>>())));
        }
        K::Star4 | K::Star5 | K::Star6 | K::Star7 | K::Star8 | K::Star10 | K::Star12 | K::Star16 | K::Star24 | K::Star32 => {
            let (n, d) = match kind {
                K::Star4 => (4, 0.25),
                K::Star5 => (5, 0.38),
                K::Star6 => (6, 0.5),
                K::Star7 => (7, 0.55),
                K::Star8 => (8, 0.7),
                K::Star10 => (10, 0.75),
                K::Star12 => (12, 0.75),
                K::Star16 => (16, 0.8),
                K::Star24 => (24, 0.8),
                _ => (32, 0.85),
            };
            let inner = a!(0, d, 0.0, 1.0);
            g.parts.push(fill(p.poly(&star_pts(n, w, h, inner))));
            let ang = -90.0 + 180.0 / n as f32;
            g.handles.push(hl(
                Map::Id,
                0,
                (w / 2.0, h / 2.0),
                on(w / 2.0, h / 2.0, w / 2.0, h / 2.0, ang),
                0.0,
                1.0,
            ));
        }
        K::RibbonDown | K::RibbonUp => {
            let up = kind == K::RibbonUp;
            let cw = a!(0, 0.5, 0.25, 0.9) * w;
            let bh = h * 0.75;
            let x0 = (w - cw) / 2.0;
            let x1 = x0 + cw;
            let e = (x0 * 0.6).max(1.0);
            let f = h - bh;
            // 아래로 늘어진 리본 (up 이면 위아래 뒤집기)
            let fy = |y: f32| if up { h - y } else { y };
            let mut q = P::new();
            q.poly(&[
                (0.0, fy(f)),
                (x0 + e * 0.3, fy(f)),
                (x0 + e * 0.3, fy(h)),
                (0.0, fy(h)),
                (e, fy((f + h) / 2.0)),
            ]);
            q.poly(&[
                (w, fy(f)),
                (x1 - e * 0.3, fy(f)),
                (x1 - e * 0.3, fy(h)),
                (w, fy(h)),
                (w - e, fy((f + h) / 2.0)),
            ]);
            g.parts.push(fill(&mut q));
            q.poly(&[(x0, fy(bh)), (x0 + e * 0.3, fy(bh)), (x0 + e * 0.3, fy(h))]);
            q.poly(&[(x1, fy(bh)), (x1 - e * 0.3, fy(bh)), (x1 - e * 0.3, fy(h))]);
            g.parts.push(part(q.take(), PartKind::Shade(-0.3)));
            q.poly(&[(x0, fy(0.0)), (x1, fy(0.0)), (x1, fy(bh)), (x0, fy(bh))]);
            g.parts.push(fill(&mut q));
            g.handles.push(hl(
                Map::Id,
                0,
                (w / 2.0 - w * 0.125, fy(0.0)),
                (w / 2.0 - w * 0.45, fy(0.0)),
                0.25,
                0.9,
            ));
        }
        K::EllipseRibbonDown | K::EllipseRibbonUp => {
            let up = kind == K::EllipseRibbonUp;
            let cw = a!(0, 0.5, 0.25, 0.9) * w;
            let x0 = (w - cw) / 2.0;
            let x1 = x0 + cw;
            let bh = h * 0.7;
            let k = h * 0.2;
            let fy = |y: f32| if up { h - y } else { y };
            let mut q = P::new();
            q.m(0.0, fy(h - bh + k))
                .l(x0 * 0.5, fy(h - bh + k * 0.5 + bh * 0.5))
                .l(0.0, fy(h))
                .q(w / 2.0, fy(h - 2.0 * k), w, fy(h))
                .l(w - x0 * 0.5, fy(h - bh + k * 0.5 + bh * 0.5))
                .l(w, fy(h - bh + k))
                .q(w / 2.0, fy(h - bh - k), 0.0, fy(h - bh + k))
                .z();
            g.parts.push(fill(&mut q));
            q.m(x0, fy(k))
                .q(w / 2.0, fy(-k), x1, fy(k))
                .l(x1, fy(k + bh))
                .q(w / 2.0, fy(bh - k), x0, fy(k + bh))
                .z();
            g.parts.push(fill(&mut q));
            g.handles.push(hl(
                Map::Id,
                0,
                (w / 2.0 - w * 0.125, fy(0.0)),
                (w / 2.0 - w * 0.45, fy(0.0)),
                0.25,
                0.9,
            ));
        }
        K::VerticalScroll | K::HorizontalScroll => {
            let r = a!(0, 0.125, 0.02, 0.25) * s;
            let vertical = kind == K::VerticalScroll;
            let map = if vertical { Map::Id } else { Map::T };
            let (lw, lh) = if vertical { (w, h) } else { (h, w) };
            let mut q = P::with(map);
            // 몸통
            q.rect(r, r, lw - 2.0 * r, lh - 2.0 * r);
            g.parts.push(fill(&mut q));
            // 위 말림
            q.rrect(0.0, 0.0, lw, 2.0 * r, r);
            g.parts.push(fill(&mut q));
            q.ell(r, r, r / 2.0, r / 2.0);
            g.parts.push(part(q.take(), PartKind::Shade(-0.25)));
            // 아래 말림
            q.rrect(0.0, lh - 2.0 * r, lw, 2.0 * r, r);
            g.parts.push(fill(&mut q));
            q.ell(lw - r, lh - r, r / 2.0, r / 2.0);
            g.parts.push(part(q.take(), PartKind::Shade(-0.25)));
            g.handles.push(hl(map, 0, (lw / 2.0, 0.0), (lw / 2.0, s * 0.25), 0.0, 0.25));
        }
        K::Wave | K::DoubleWave => {
            let amp = a!(0, 0.125, 0.0, 0.25) * h;
            let double = kind == K::DoubleWave;
            let edge = |q: &mut P, y: f32, rev: bool| {
                let n = if double { 2 } else { 1 };
                let seg = w / n as f32;
                for i in 0..n {
                    let (xa, xb) = if rev {
                        (w - seg * i as f32, w - seg * (i + 1) as f32)
                    } else {
                        (seg * i as f32, seg * (i + 1) as f32)
                    };
                    let sgn = if rev { -1.0 } else { 1.0 };
                    q.c(
                        xa + (xb - xa) / 3.0,
                        y - amp * 2.0 * sgn,
                        xa + 2.0 * (xb - xa) / 3.0,
                        y + amp * 2.0 * sgn,
                        xb,
                        y,
                    );
                }
            };
            p.m(0.0, amp);
            edge(&mut p, amp, false);
            p.l(w, h - amp);
            edge(&mut p, h - amp, true);
            p.z();
            g.parts.push(fill(&mut p));
            g.handles.push(hl(Map::Id, 0, (0.0, 0.0), (0.0, h * 0.25), 0.0, 0.25));
        }

        // ───────── 실행 단추 ─────────
        K::ActionBack
        | K::ActionForward
        | K::ActionBeginning
        | K::ActionEnd
        | K::ActionHome
        | K::ActionInfo
        | K::ActionReturn
        | K::ActionMovie
        | K::ActionDocument
        | K::ActionSound
        | K::ActionHelp
        | K::ActionBlank => {
            g.parts.push(fill(p.rect(0.0, 0.0, w, h)));
            let (cx, cy) = (w / 2.0, h / 2.0);
            let u = s * 0.3; // 그림 반지름
            let mut q = P::new();
            let mut line: Option<f32> = None;
            match kind {
                K::ActionBack => {
                    q.poly(&[(cx - u, cy), (cx + u, cy - u), (cx + u, cy + u)]);
                }
                K::ActionForward => {
                    q.poly(&[(cx + u, cy), (cx - u, cy - u), (cx - u, cy + u)]);
                }
                K::ActionBeginning => {
                    q.poly(&[(cx - u * 0.6, cy), (cx + u, cy - u), (cx + u, cy + u)]);
                    q.rect(cx - u, cy - u, u * 0.3, 2.0 * u);
                }
                K::ActionEnd => {
                    q.poly(&[(cx + u * 0.6, cy), (cx - u, cy - u), (cx - u, cy + u)]);
                    q.rect(cx + u * 0.7, cy - u, u * 0.3, 2.0 * u);
                }
                K::ActionHome => {
                    q.poly(&[
                        (cx, cy - u),
                        (cx + u, cy),
                        (cx + u * 0.7, cy),
                        (cx + u * 0.7, cy + u),
                        (cx - u * 0.7, cy + u),
                        (cx - u * 0.7, cy),
                        (cx - u, cy),
                    ]);
                }
                K::ActionInfo => {
                    q.ell(cx, cy, u, u);
                    g.parts.push(part(q.take(), PartKind::Icon));
                    q.ell(cx, cy - u * 0.5, u * 0.14, u * 0.14)
                        .rect(cx - u * 0.12, cy - u * 0.2, u * 0.24, u * 0.85);
                    g.parts.push(part(q.take(), PartKind::Shade(0.6)));
                }
                K::ActionReturn => {
                    q.m(cx + u * 0.6, cy - u)
                        .l(cx + u * 0.6, cy + u * 0.2)
                        .a(u * 0.6, u * 0.6, false, true, cx - u * 0.6, cy + u * 0.2)
                        .l(cx - u * 0.6, cy - u * 0.4);
                    line = Some(0.07);
                    g.parts.push(part(q.take(), PartKind::IconLine(0.07)));
                    q.poly(&[(cx - u, cy - u * 0.3), (cx - u * 0.6, cy - u), (cx - u * 0.2, cy - u * 0.3)]);
                }
                K::ActionMovie => {
                    q.rect(cx - u, cy - u * 0.6, u * 1.3, u * 1.2);
                    q.poly(&[
                        (cx + u * 0.4, cy - u * 0.1),
                        (cx + u, cy - u * 0.5),
                        (cx + u, cy + u * 0.5),
                        (cx + u * 0.4, cy + u * 0.1),
                    ]);
                }
                K::ActionDocument => {
                    q.poly(&[
                        (cx - u * 0.7, cy - u),
                        (cx + u * 0.3, cy - u),
                        (cx + u * 0.7, cy - u * 0.6),
                        (cx + u * 0.7, cy + u),
                        (cx - u * 0.7, cy + u),
                    ]);
                }
                K::ActionSound => {
                    q.poly(&[
                        (cx - u, cy - u * 0.35),
                        (cx - u * 0.5, cy - u * 0.35),
                        (cx, cy - u),
                        (cx, cy + u),
                        (cx - u * 0.5, cy + u * 0.35),
                        (cx - u, cy + u * 0.35),
                    ]);
                    let mut r = P::new();
                    r.m(cx + u * 0.3, cy - u * 0.4).q(cx + u * 0.6, cy, cx + u * 0.3, cy + u * 0.4);
                    r.m(cx + u * 0.55, cy - u * 0.75).q(cx + u * 1.05, cy, cx + u * 0.55, cy + u * 0.75);
                    g.parts.push(part(r.take(), PartKind::IconLine(0.06)));
                }
                K::ActionHelp => {
                    q.m(cx - u * 0.55, cy - u * 0.4)
                        .c(
                            cx - u * 0.55,
                            cy - u * 1.05,
                            cx + u * 0.55,
                            cy - u * 1.05,
                            cx + u * 0.55,
                            cy - u * 0.4,
                        )
                        .c(cx + u * 0.55, cy, cx, cy - u * 0.05, cx, cy + u * 0.35);
                    g.parts.push(part(q.take(), PartKind::IconLine(0.09)));
                    q.ell(cx, cy + u * 0.8, u * 0.13, u * 0.13);
                }
                _ => {}
            }
            let _ = line;
            let d = q.take();
            if !d.is_empty() {
                g.parts.push(part(d, PartKind::Icon));
            }
        }
    }
    (g, def)
}

/// CSS 로 그리는 도형 (사각형·타원: 모서리 반경·CSS 테두리를 그대로 쓴다)
pub fn css_drawn(kind: ShapeKind, adjust: &[f32]) -> bool {
    matches!(kind, ShapeKind::Rect | ShapeKind::Ellipse) && adjust.is_empty()
}

/// 선처럼 테두리만 있는 도형인가 (채우기 색을 선 색으로 쓴다)
fn line_like(g: &Geom) -> bool {
    g.parts.iter().all(|p| matches!(p.kind, PartKind::Stroke | PartKind::Head))
}

/// 핸들 좌표를 뒤집기에 맞춘다
fn flip_handle(h: &mut Handle, w: f32, hh: f32, fx: bool, fy: bool) {
    let fp = |p: &mut [f32; 2]| {
        if fx {
            p[0] = w - p[0];
        }
        if fy {
            p[1] = hh - p[1];
        }
    };
    match h {
        Handle::L { a, b, .. } => {
            fp(a);
            fp(b);
        }
        Handle::Xy { o, sx, sy, .. } => {
            fp(o);
            if fx {
                *sx = -*sx;
            }
            if fy {
                *sy = -*sy;
            }
        }
        Handle::A { c, rx, ry, .. } => {
            fp(c);
            if fx {
                *rx = -*rx;
            }
            if fy {
                *ry = -*ry;
            }
        }
    }
}

/// 편집 화면용 도형 정보: 윤곽(뒤집기 전), 핸들(뒤집기 반영), 지금 조절값.
/// `{"parts":[{"d","k":"fill"|"line"|"head"}],"h":[핸들],"v":[값]}`
pub fn edit_info(kind: ShapeKind, adjust: &[f32], flip_h: bool, flip_v: bool, w: f32, h: f32) -> serde_json::Value {
    let mut g = geom(kind, w, h, adjust);
    for hd in &mut g.handles {
        flip_handle(hd, w, h, flip_h, flip_v);
    }
    let parts: Vec<serde_json::Value> = g
        .parts
        .iter()
        .map(|p| {
            let k = match p.kind {
                PartKind::Stroke | PartKind::IconLine(_) => "line",
                PartKind::Head => "head",
                _ => "fill",
            };
            serde_json::json!({ "d": p.d, "k": k })
        })
        .collect();
    // f32 → f64 변환 잡음(0.30000001…)을 없앤다
    let vals: Vec<f64> = current(kind, adjust).iter().map(|x| (*x as f64 * 1e4).round() / 1e4).collect();
    serde_json::json!({ "parts": parts, "h": g.handles, "v": vals })
}

/// 삽입 갤러리 미리보기: 모든 도형을 size×size 로
pub fn catalog(size: f32) -> serde_json::Value {
    let list: Vec<serde_json::Value> = ShapeKind::ALL
        .iter()
        .map(|k| {
            let mut v = edit_info(*k, &[], false, false, size, size);
            v["kind"] = serde_json::to_value(k).unwrap_or_default();
            v.as_object_mut().map(|o| o.remove("h"));
            v
        })
        .collect();
    serde_json::Value::Array(list)
}

/// 지금 조절값 (빠진 값은 기본값으로 채움)
pub fn current(kind: ShapeKind, adjust: &[f32]) -> Vec<f32> {
    let mut v = defaults(kind);
    for (i, x) in adjust.iter().enumerate().take(v.len()) {
        if x.is_finite() {
            v[i] = *x;
        }
    }
    v
}

/// 도형 바깥 모양 경로 (그림을 도형 모양으로 오릴 때). 채우는 부분만 합친다.
/// (경로, evenodd 여부). 경로 글자는 숫자·공백·명령 글자뿐이라 CSS `path('…')` 에 그대로 넣어도 된다.
pub fn clip_path(kind: ShapeKind, w: f32, h: f32) -> (String, bool) {
    let g = geom(kind, w, h, &[]);
    let parts: Vec<&Part> = g
        .parts
        .iter()
        .filter(|p| matches!(p.kind, PartKind::Fill | PartKind::FillOnly | PartKind::Shade(_)))
        .collect();
    let d = parts.iter().map(|p| p.d.as_str()).collect::<Vec<_>>().join(" ");
    (d, parts.iter().any(|p| p.evenodd))
}

/// 도형 SVG. el_id 는 그라디언트·패턴 id 에 쓴다. image 는 그림 채우기 (주소, 맞춤)
pub fn render_svg(out: &mut String, el: &Element, image: Option<(&str, ImageFit)>) {
    let Content::Shape {
        shape: kind,
        adjust,
        flip_h,
        flip_v,
    } = &el.content
    else {
        return;
    };
    let (kind, flip_h, flip_v, st, f, el_id) = (*kind, *flip_h, *flip_v, &el.style, &el.frame, el.id.as_str());
    let g = geom(kind, f.w, f.h, adjust);
    let s = f.w.min(f.h);
    let gid: String = el_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let mut defs = String::new();
    let paint = match &st.fill {
        Fill::None => "none".to_string(),
        Fill::Solid { color: c } => color(c),
        Fill::LinearGradient { angle, stops, shape } => {
            let radial = *shape == GradientShape::Radial;
            if radial {
                // 가운데에서 모서리까지 (상자 기준 반지름 √0.5)
                let _ = write!(defs, "<defs><radialGradient id=\"sfg-{gid}\" cx=\"0.5\" cy=\"0.5\" r=\"0.71\">");
            } else {
                let (sn, cs) = (angle * PI / 180.0).sin_cos();
                let _ = write!(
                    defs,
                    "<defs><linearGradient id=\"sfg-{gid}\" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\">",
                    num(0.5 - 0.5 * sn),
                    num(0.5 + 0.5 * cs),
                    num(0.5 + 0.5 * sn),
                    num(0.5 - 0.5 * cs)
                );
            }
            for stp in stops {
                let _ = write!(
                    defs,
                    "<stop offset=\"{}\" stop-color=\"{}\"/>",
                    num(stp.offset.clamp(0.0, 1.0)),
                    color(&stp.color)
                );
            }
            defs.push_str(if radial {
                "</radialGradient></defs>"
            } else {
                "</linearGradient></defs>"
            });
            format!("url(#sfg-{gid})")
        }
        // 그림 채우기: 도형 크기만 한 패턴 한 장으로 칠해 도형 모양대로 잘린다
        Fill::Image { .. } => match image {
            Some((url, fit)) => {
                let aspect = match fit {
                    ImageFit::Cover => "xMidYMid slice",
                    ImageFit::Contain => "xMidYMid meet",
                    ImageFit::Stretch => "none",
                };
                let _ = write!(
                    defs,
                    "<defs><pattern id=\"sfi-{gid}\" patternUnits=\"userSpaceOnUse\" x=\"0\" y=\"0\" width=\"{w}\" height=\"{h}\"><image href=\"{}\" width=\"{w}\" height=\"{h}\" preserveAspectRatio=\"{aspect}\"/></pattern></defs>",
                    esc_attr(url),
                    w = num(f.w),
                    h = num(f.h)
                );
                format!("url(#sfi-{gid})")
            }
            None => "none".to_string(),
        },
    };
    let lines = line_like(&g);
    let (stroke, sw, dash) = match &st.border {
        Some(b) => {
            let dash = match b.style {
                BorderStyle::Solid => String::new(),
                BorderStyle::Dashed => format!(" stroke-dasharray=\"{0} {0}\"", num(b.width.max(0.5) * 3.0)),
                BorderStyle::Dotted => format!(
                    " stroke-dasharray=\"0.01 {}\" stroke-linecap=\"round\"",
                    num(b.width.max(0.5) * 2.0)
                ),
            };
            (color(&b.color), b.width.max(0.0), dash)
        }
        None if lines => (
            match &st.fill {
                Fill::Solid { color: c } => color(c),
                Fill::LinearGradient { stops, .. } if !stops.is_empty() => color(&stops[0].color),
                _ => "#111827".into(),
            },
            4.0,
            String::new(),
        ),
        None => ("none".into(), 0.0, String::new()),
    };
    let mut tf = String::new();
    if flip_h || flip_v {
        let _ = write!(
            tf,
            " transform=\"translate({} {}) scale({} {})\"",
            num(if flip_h { f.w } else { 0.0 }),
            num(if flip_v { f.h } else { 0.0 }),
            if flip_h { -1 } else { 1 },
            if flip_v { -1 } else { 1 }
        );
    }
    let _ = write!(
        out,
        "<svg class=\"sf-shape-svg\" viewBox=\"0 0 {} {}\" preserveAspectRatio=\"none\" style=\"position:absolute;inset:0;width:100%;height:100%;overflow:visible\">{defs}<g{tf} stroke-linejoin=\"round\">",
        num(f.w),
        num(f.h)
    );
    let stroke_attr = |out: &mut String| {
        if stroke != "none" && sw > 0.0 {
            let _ = write!(out, " stroke=\"{stroke}\" stroke-width=\"{}\"{dash}", num(sw));
        }
    };
    for p in &g.parts {
        let rule = if p.evenodd { " fill-rule=\"evenodd\"" } else { "" };
        match p.kind {
            PartKind::Fill | PartKind::FillOnly => {
                let _ = write!(out, "<path d=\"{}\" fill=\"{paint}\"{rule}", p.d);
                if p.kind == PartKind::Fill {
                    stroke_attr(out);
                }
                out.push_str("/>");
            }
            PartKind::Shade(k) => {
                let _ = write!(out, "<path d=\"{}\" fill=\"{paint}\"{rule}/>", p.d);
                let (c, o) = if k < 0.0 { ("#000", -k) } else { ("#fff", k) };
                let _ = write!(out, "<path d=\"{}\" fill=\"{c}\" fill-opacity=\"{}\"{rule}", p.d, num(o.min(1.0)));
                stroke_attr(out);
                out.push_str("/>");
            }
            PartKind::Stroke => {
                let w = if sw > 0.0 { sw } else { 1.5 };
                let c = if stroke != "none" { stroke.as_str() } else { "rgba(0,0,0,.45)" };
                let _ = write!(
                    out,
                    "<path d=\"{}\" fill=\"none\" stroke=\"{c}\" stroke-width=\"{}\" stroke-linecap=\"round\"{dash}/>",
                    p.d,
                    num(w)
                );
            }
            PartKind::Head => {
                let c = if stroke != "none" { stroke.as_str() } else { "#111827" };
                let k = (sw.max(1.0) / 4.0).max(0.5);
                let (tx, ty) = p.tip.unwrap_or((0.0, 0.0));
                let _ = write!(
                    out,
                    "<path d=\"{}\" fill=\"{c}\" transform=\"translate({} {}) scale({}) translate({} {})\"/>",
                    p.d,
                    num(tx),
                    num(ty),
                    num(k),
                    num(-tx),
                    num(-ty)
                );
            }
            PartKind::Icon => {
                let _ = write!(out, "<path d=\"{}\" fill=\"{paint}\"{rule}/>", p.d);
                let _ = write!(
                    out,
                    "<path d=\"{}\" fill=\"#000\" fill-opacity=\"{}\"{rule}/>",
                    p.d,
                    if paint == "none" { "0.6" } else { "0.38" }
                );
            }
            PartKind::IconLine(k) => {
                let _ = write!(
                    out,
                    "<path d=\"{}\" fill=\"none\" stroke=\"#000\" stroke-opacity=\"0.5\" stroke-width=\"{}\" stroke-linecap=\"round\"/>",
                    p.d,
                    num((k * s).max(1.0))
                );
            }
        }
    }
    out.push_str("</g></svg>");
}

/// 조절점을 끄는 동안 캔버스가 쓰는 도형 SVG: 요소는 그대로 두고 조절값만 바꿔 그린다.
/// 그림 채우기는 넣지 않는다 (경로 `d`·`transform` 만 옮겨 쓰므로 경로 수·순서는 같다).
pub fn preview_svg(el: &Element, adjust: &[f32]) -> String {
    let mut el = el.clone();
    if let Content::Shape { adjust: a, .. } = &mut el.content {
        *a = adjust.to_vec();
    }
    let mut out = String::new();
    render_svg(&mut out, &el, None);
    out
}

/// 열린 선 (괄호 등): 테두리만
fn fill_open(p: &mut P) -> Part {
    part(p.take(), PartKind::Stroke)
}

/// 선 화살촉: tip 쪽으로 from 에서 오는 방향
fn head(tip: (f32, f32), from: (f32, f32)) -> Part {
    let (dx, dy) = (tip.0 - from.0, tip.1 - from.1);
    let len = (dx * dx + dy * dy).sqrt().max(0.001);
    let (ux, uy) = (dx / len, dy / len);
    // 크기는 선 굵기에 맞춰 렌더러가 키운다: 여기서는 단위 길이 1 기준 모양을 HEAD_UNIT 배로
    let k = HEAD_UNIT.min(len * 0.3);
    let (bx, by) = (tip.0 - ux * k, tip.1 - uy * k);
    let (nx, ny) = (-uy * k * 0.45, ux * k * 0.45);
    let mut p = P::new();
    p.poly(&[tip, (bx + nx, by + ny), (bx - nx, by - ny)]);
    Part {
        d: p.take(),
        kind: PartKind::Head,
        evenodd: false,
        tip: Some(tip),
    }
}

/// 화살촉 기본 길이 (px). 렌더러는 선 굵기에 따라 경로를 다시 만들지 않고 이 크기를 쓴다
pub const HEAD_UNIT: f32 = 18.0;

fn orient(kind: ShapeKind, w: f32, h: f32) -> (Map, f32, f32) {
    match kind {
        ShapeKind::ArrowLeft => (Map::Mx(w), w, h),
        ShapeKind::ArrowUp => (Map::Tm(h), h, w),
        ShapeKind::ArrowDown => (Map::T, h, w),
        _ => (Map::Id, w, h),
    }
}

fn cloud(w: f32, h: f32) -> P {
    let mut p = P::new();
    let n = 10;
    let (cx, cy, rx, ry) = (w / 2.0, h / 2.0, w * 0.4, h * 0.36);
    let pts: Vec<(f32, f32)> = (0..n)
        .map(|i| {
            let wob = if i % 2 == 0 { 1.0 } else { 0.9 };
            on(cx, cy, rx * wob, ry * wob, -90.0 + 360.0 * i as f32 / n as f32)
        })
        .collect();
    p.m(pts[0].0, pts[0].1);
    for i in 0..n {
        let (a, b) = (pts[i], pts[(i + 1) % n]);
        let chord = ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt();
        p.a(chord * 0.62, chord * 0.62, false, true, b.0, b.1);
    }
    p.z();
    p
}

fn doc_shape(x: f32, y: f32, w: f32, h: f32) -> P {
    let a = h / 10.0;
    let mut p = P::new();
    p.m(x, y)
        .l(x + w, y)
        .l(x + w, y + h - a)
        .c(x + w * 0.75, y + h - 3.0 * a, x + w * 0.5, y + h, x + w * 0.25, y + h)
        .q(x + w * 0.1, y + h, x, y + h - a)
        .z();
    p
}

/// 사각형(둥근 모서리 r) + 꼬리 끝 (px, py)
fn wedge_box(p: &mut P, w: f32, h: f32, r: f32, px: f32, py: f32) {
    let inside = (0.0..=w).contains(&px) && (0.0..=h).contains(&py);
    let r = r.min(w / 2.0).min(h / 2.0);
    if inside {
        p.rrect(0.0, 0.0, w, h, r);
        return;
    }
    // 꼬리가 나갈 변: 중심에서 본 방향 (가로세로 비율 보정)
    let (dx, dy) = ((px - w / 2.0) / w, (py - h / 2.0) / h);
    let side = if dy.abs() >= dx.abs() {
        if dy > 0.0 { 2 } else { 0 }
    } else if dx > 0.0 {
        1
    } else {
        3
    };
    let bw = (if side % 2 == 0 { w } else { h }) * 0.1;
    let clampx = |v: f32| v.clamp(r + bw, w - r - bw);
    let clampy = |v: f32| v.clamp(r + bw, h - r - bw);
    let bx = clampx(w / 2.0 + (px - w / 2.0) * 0.4);
    let by = clampy(h / 2.0 + (py - h / 2.0) * 0.4);
    p.m(r, 0.0);
    if side == 0 {
        p.l(bx - bw, 0.0).l(px, py).l(bx + bw, 0.0);
    }
    p.l(w - r, 0.0);
    if r > 0.0 {
        p.a(r, r, false, true, w, r);
    }
    if side == 1 {
        p.l(w, by - bw).l(px, py).l(w, by + bw);
    }
    p.l(w, h - r);
    if r > 0.0 {
        p.a(r, r, false, true, w - r, h);
    }
    if side == 2 {
        p.l(bx + bw, h).l(px, py).l(bx - bw, h);
    }
    p.l(r, h);
    if r > 0.0 {
        p.a(r, r, false, true, 0.0, h - r);
    }
    if side == 3 {
        p.l(0.0, by + bw).l(px, py).l(0.0, by - bw);
    }
    p.l(0.0, r);
    if r > 0.0 {
        p.a(r, r, false, true, r, 0.0);
    }
    p.z();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_shape_has_paths_and_finite_numbers() {
        for k in ShapeKind::ALL {
            let g = geom(*k, 300.0, 200.0, &[]);
            assert!(!g.parts.is_empty(), "{k:?}");
            for p in &g.parts {
                assert!(!p.d.contains("NaN") && !p.d.contains("inf"), "{k:?}: {}", p.d);
            }
            // 조절값이 있으면 핸들도 있다
            assert_eq!(defaults(*k).is_empty(), g.handles.is_empty(), "{k:?}");
        }
    }

    #[test]
    fn round_rect_radius_follows_adjust() {
        let g = geom(ShapeKind::RoundRect, 200.0, 100.0, &[0.5]);
        assert!(g.parts[0].d.starts_with("M50 0 L150 0 A50 50"));
        assert_eq!(defaults(ShapeKind::RoundRect), vec![0.1667]);
    }

    #[test]
    fn preview_svg_changes_only_paths() {
        let el: Element = serde_json::from_value(serde_json::json!({
            "id": "e1",
            "frame": { "x": 10, "y": 20, "w": 200, "h": 100 },
            "content": { "type": "shape", "shape": "roundRect", "adjust": [0.1] }
        }))
        .unwrap();
        let before = preview_svg(&el, &[0.1]);
        let after = preview_svg(&el, &[0.5]);
        let paths = |s: &str| s.matches("<path").count();
        assert_eq!(paths(&before), paths(&after));
        assert_ne!(before, after);
        assert!(after.contains("A50 50"), "{after}");
        // 원래 요소는 바뀌지 않는다
        assert!(matches!(&el.content, Content::Shape { adjust, .. } if adjust == &vec![0.1]));
        // 저장된 조절값으로 그린 것과 같다
        let mut out = String::new();
        render_svg(&mut out, &el, None);
        assert_eq!(out, before);
    }
}
