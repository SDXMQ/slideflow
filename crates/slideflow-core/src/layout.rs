//! 오토 레이아웃 (프론트엔드 모드): 프레임 요소(`Content::Frame`)가 자식 요소를 flex·grid 처럼 늘어놓는다.
//!
//! - 문서는 평평하다: 자식도 슬라이드 `elements` 에 그대로 있고, 프레임은 자식 id 목록만 가진다.
//! - [`relayout`] 이 자식(과 "내용에 맞춤" 프레임)의 `frame` 을 계산해 문서에 적어 둔다.
//!   편집 화면의 선택 상자·스냅이 그 값을 그대로 쓰고, 내보낸 웹은 같은 규칙의 CSS flex·grid 로 그린다
//!   (export/html.rs `layout_css`, `flow_item_css`). 두 계산이 같도록 규칙을 맞춰 두었다:
//!   - 고정 크기 자식은 줄어들지 않는다 (`flex-shrink:0`).
//!   - 채우기(Fill) 자식은 남은 공간을 똑같이 나눈다 (`flex:1 1 0`). 줄바꿈하면 주축 채우기는 고정으로 다룬다.
//!   - 여러 줄·grid 행은 위에서부터 쌓는다 (`align-content:start`).
//! - 회전은 계산에서 빼고 너비·높이만 쓴다.

use std::collections::{HashMap, HashSet};

use crate::model::{
    AutoLayout, Content, Element, Frame, FrameContent, Id, LayoutAlign, LayoutJustify, LayoutMode, Presentation, SizeMode, Slide,
};

/// 프레임 자식 수 상한.
pub const MAX_CHILDREN: usize = 500;
/// grid 열 수 범위.
pub const COLUMNS_RANGE: std::ops::RangeInclusive<u32> = 1..=24;
/// 간격·안쪽 여백 상한 (px).
pub const SPACING_MAX: f32 = 10_000.0;

impl AutoLayout {
    /// 값 검사 (삽입·교체 공통).
    pub fn validate(&self) -> Result<(), String> {
        let ok = |v: f32| v.is_finite() && (0.0..=SPACING_MAX).contains(&v);
        if !(ok(self.gap) && ok(self.cross_gap) && self.padding.iter().all(|v| ok(*v))) {
            return Err("간격·여백은 0 ~ 10000 px 사이여야 해요".into());
        }
        if !COLUMNS_RANGE.contains(&self.columns) {
            return Err("열 수는 1 ~ 24 사이여야 해요".into());
        }
        Ok(())
    }

    pub fn is_active(&self) -> bool {
        self.mode != LayoutMode::None
    }
}

impl FrameContent {
    pub fn validate(&self) -> Result<(), String> {
        self.layout.validate()?;
        if self.children.len() > MAX_CHILDREN {
            return Err("프레임 자식이 너무 많아요".into());
        }
        Ok(())
    }
}

/// 슬라이드 안 프레임 → 자식 관계. 잘못된 참조(없는 요소·자기 자신·다른 프레임이 먼저 가진 요소·순환)는 뺀다.
/// 레이아웃이 꺼진 프레임은 자식을 갖지 않은 것으로 본다 (자식은 제자리에 그대로 그린다).
pub struct Tree<'a> {
    pub slide: &'a Slide,
    index: HashMap<&'a str, usize>,
    /// 프레임 요소 index → 자식 요소 index (순서대로)
    kids: HashMap<usize, Vec<usize>>,
    /// 자식 요소 index → 부모 프레임 index
    parent: HashMap<usize, usize>,
}

impl<'a> Tree<'a> {
    pub fn new(slide: &'a Slide) -> Self {
        let index: HashMap<&str, usize> = slide.elements.iter().enumerate().map(|(i, e)| (e.id.as_str(), i)).collect();
        let mut kids: HashMap<usize, Vec<usize>> = HashMap::new();
        let mut parent: HashMap<usize, usize> = HashMap::new();
        for (fi, el) in slide.elements.iter().enumerate() {
            let Content::Frame(fc) = &el.content else { continue };
            if !fc.layout.is_active() {
                continue;
            }
            let mut list = vec![];
            for cid in &fc.children {
                let Some(&ci) = index.get(cid.as_str()) else { continue };
                if ci == fi || parent.contains_key(&ci) {
                    continue;
                }
                // 순환 막기: 자식이 이 프레임의 조상이면 뺀다
                let mut up = Some(fi);
                let mut cycle = false;
                while let Some(a) = up {
                    if a == ci {
                        cycle = true;
                        break;
                    }
                    up = parent.get(&a).copied();
                }
                if cycle {
                    continue;
                }
                parent.insert(ci, fi);
                list.push(ci);
            }
            kids.insert(fi, list);
        }
        Self {
            slide,
            index,
            kids,
            parent,
        }
    }

    /// 레이아웃 안에서 흐르는 자식인지 (내보낼 때 부모 안에 넣는다)
    pub fn is_flow_child(&self, i: usize) -> bool {
        self.parent.contains_key(&i)
    }

    pub fn parent_of(&self, i: usize) -> Option<usize> {
        self.parent.get(&i).copied()
    }

    /// 프레임의 자식 index 목록 (레이아웃이 꺼졌거나 프레임이 아니면 비어 있음)
    pub fn children_of(&self, i: usize) -> &[usize] {
        self.kids.get(&i).map(Vec::as_slice).unwrap_or(&[])
    }

    pub fn index_of(&self, id: &str) -> Option<usize> {
        self.index.get(id).copied()
    }

    fn el(&self, i: usize) -> &'a Element {
        &self.slide.elements[i]
    }

    fn layout(&self, i: usize) -> Option<&'a AutoLayout> {
        match &self.el(i).content {
            Content::Frame(fc) if fc.layout.is_active() => Some(&fc.layout),
            _ => None,
        }
    }

    /// 안쪽 여백 + 테두리 두께 (CSS `box-sizing:border-box` 와 같게)
    fn insets(&self, i: usize, l: &AutoLayout) -> [f32; 4] {
        let b = self.el(i).style.border.as_ref().map_or(0.0, |b| b.width.max(0.0));
        l.padding.map(|p| p + b)
    }

    /// 요소의 자연 크기: 고정이면 frame 크기, "내용에 맞춤" 프레임이면 자식으로 계산.
    fn measure(&self, i: usize) -> (f32, f32) {
        let el = self.el(i);
        let (mut w, mut h) = (el.frame.w, el.frame.h);
        let Some(l) = self.layout(i) else { return (w, h) };
        let item = el.web.item;
        let hug_w = item.width == SizeMode::Hug;
        let hug_h = item.height == SizeMode::Hug;
        if !hug_w && !hug_h {
            return (w, h);
        }
        let kids: Vec<(f32, f32)> = self.children_of(i).iter().map(|&c| self.measure(c)).collect();
        let [pt, pr, pb, pl] = self.insets(i, l);
        let (cw, ch) = content_size(l, &kids);
        if hug_w {
            w = (cw + pl + pr).max(1.0);
        }
        if hug_h {
            h = (ch + pt + pb).max(1.0);
        }
        (w, h)
    }

    /// 프레임 `i` 를 `f` 에 두고 자식들을 배치한다. 바뀐 frame 을 `out` 에 모은다.
    fn place(&self, i: usize, f: Frame, out: &mut Vec<(Id, Frame)>) {
        let el = self.el(i);
        if !same(&el.frame, &f) {
            out.push((el.id.clone(), f));
        }
        let Some(l) = self.layout(i) else { return };
        let kids = self.children_of(i);
        if kids.is_empty() {
            return;
        }
        let [pt, pr, pb, pl] = self.insets(i, l);
        let inner = Frame {
            x: f.x + pl,
            y: f.y + pt,
            w: (f.w - pl - pr).max(0.0),
            h: (f.h - pt - pb).max(0.0),
            rotation: 0.0,
        };
        let items: Vec<Item> = kids
            .iter()
            .map(|&c| {
                let (w, h) = self.measure(c);
                let it = self.el(c).web.item;
                Item {
                    w,
                    h,
                    fill_w: it.width == SizeMode::Fill,
                    fill_h: it.height == SizeMode::Fill,
                }
            })
            .collect();
        let rects = match l.mode {
            LayoutMode::Row | LayoutMode::Column => flex(l, &inner, &items),
            LayoutMode::Grid => grid(l, &inner, &items),
            LayoutMode::None => return,
        };
        for (&c, r) in kids.iter().zip(rects) {
            let cf = Frame {
                x: round2(r.0),
                y: round2(r.1),
                w: round2(r.2.max(1.0)),
                h: round2(r.3.max(1.0)),
                rotation: self.el(c).frame.rotation,
            };
            self.place(c, cf, out);
        }
    }
}

#[derive(Clone, Copy)]
struct Item {
    w: f32,
    h: f32,
    fill_w: bool,
    fill_h: bool,
}

/// 자식 내용 크기 (안쪽 여백 제외). 줄바꿈은 무시한다 ("내용에 맞춤"이면 한 줄로 늘어선다).
fn content_size(l: &AutoLayout, kids: &[(f32, f32)]) -> (f32, f32) {
    if kids.is_empty() {
        return (0.0, 0.0);
    }
    let n = kids.len() as f32;
    match l.mode {
        LayoutMode::Row => (
            kids.iter().map(|k| k.0).sum::<f32>() + l.gap * (n - 1.0),
            kids.iter().map(|k| k.1).fold(0.0, f32::max),
        ),
        LayoutMode::Column => (
            kids.iter().map(|k| k.0).fold(0.0, f32::max),
            kids.iter().map(|k| k.1).sum::<f32>() + l.gap * (n - 1.0),
        ),
        LayoutMode::Grid => {
            // 내보낸 CSS 가 열 수만큼 칸을 만들기 때문에 자식이 적어도 열 수 그대로 잰다
            let cols = l.columns.max(1) as usize;
            let col_w = kids.iter().map(|k| k.0).fold(0.0, f32::max);
            let rows: Vec<f32> = kids.chunks(cols).map(|r| r.iter().map(|k| k.1).fold(0.0, f32::max)).collect();
            (
                col_w * cols as f32 + l.gap * (cols as f32 - 1.0),
                rows.iter().sum::<f32>() + l.cross_gap * (rows.len() as f32 - 1.0),
            )
        }
        LayoutMode::None => (0.0, 0.0),
    }
}

/// flex 배치. 반환: 자식별 (x, y, w, h)
fn flex(l: &AutoLayout, inner: &Frame, items: &[Item]) -> Vec<(f32, f32, f32, f32)> {
    let row = l.mode == LayoutMode::Row;
    // 주축(m)·교차축(c)으로 바꿔 계산
    let (im, ic) = if row { (inner.w, inner.h) } else { (inner.h, inner.w) };
    let main = |it: &Item| if row { it.w } else { it.h };
    let cross = |it: &Item| if row { it.h } else { it.w };
    // 줄바꿈하면 주축 채우기는 고정처럼 다룬다 (줄 나누기가 늘어난 크기에 끌려가지 않게)
    let fill_m = |it: &Item| !l.wrap && if row { it.fill_w } else { it.fill_h };
    let fill_c = |it: &Item| if row { it.fill_h } else { it.fill_w };

    // 줄 나누기
    let mut lines: Vec<Vec<usize>> = vec![];
    if l.wrap {
        let mut cur: Vec<usize> = vec![];
        let mut used = 0.0;
        for (i, it) in items.iter().enumerate() {
            let add = main(it) + if cur.is_empty() { 0.0 } else { l.gap };
            if !cur.is_empty() && used + add > im + 0.01 {
                lines.push(std::mem::take(&mut cur));
                used = 0.0;
                cur.push(i);
                used += main(it);
            } else {
                cur.push(i);
                used += add;
            }
        }
        if !cur.is_empty() {
            lines.push(cur);
        }
    } else {
        lines.push((0..items.len()).collect());
    }
    let single = lines.len() == 1;

    let mut out = vec![(0.0, 0.0, 0.0, 0.0); items.len()];
    let mut line_c = 0.0;
    for line in &lines {
        let n = line.len() as f32;
        let fills = line.iter().filter(|&&i| fill_m(&items[i])).count() as f32;
        // 채우기 자식의 기준 크기는 0 (flex:1 1 0)
        let basis = |i: usize| if fill_m(&items[i]) { 0.0 } else { main(&items[i]) };
        let used: f32 = line.iter().map(|&i| basis(i)).sum::<f32>() + l.gap * (n - 1.0);
        let free = im - used;
        let grow = if fills > 0.0 { free.max(0.0) / fills } else { 0.0 };
        let sizes_m: Vec<f32> = line
            .iter()
            .map(|&i| if fill_m(&items[i]) { basis(i) + grow } else { main(&items[i]) })
            .collect();
        let left = if fills > 0.0 { 0.0 } else { free };
        let (mut pos, step) = match l.justify {
            LayoutJustify::Start => (0.0, l.gap),
            LayoutJustify::Center => (left / 2.0, l.gap),
            LayoutJustify::End => (left, l.gap),
            LayoutJustify::SpaceBetween if n > 1.0 && left > 0.0 => (0.0, l.gap + left / (n - 1.0)),
            LayoutJustify::SpaceBetween => (0.0, l.gap),
        };
        // 줄의 교차축 크기: 한 줄이면 안쪽 크기 전체, 여러 줄이면 가장 큰 자식
        let lc = if single {
            ic
        } else {
            line.iter()
                .filter(|&&i| !fill_c(&items[i]))
                .map(|&i| cross(&items[i]))
                .fold(0.0, f32::max)
        };
        for (k, &i) in line.iter().enumerate() {
            let it = &items[i];
            let sc = if fill_c(it) { lc } else { cross(it) };
            let oc = match l.align {
                _ if fill_c(it) => 0.0,
                LayoutAlign::Start => 0.0,
                LayoutAlign::Center => (lc - sc) / 2.0,
                LayoutAlign::End => lc - sc,
            };
            let (m0, c0) = (pos, line_c + oc);
            out[i] = if row {
                (inner.x + m0, inner.y + c0, sizes_m[k], sc)
            } else {
                (inner.x + c0, inner.y + m0, sc, sizes_m[k])
            };
            pos += sizes_m[k] + step;
        }
        line_c += lc + l.cross_gap;
    }
    out
}

/// grid 배치: 같은 너비의 열, 행 높이는 그 행에서 가장 큰 자식.
fn grid(l: &AutoLayout, inner: &Frame, items: &[Item]) -> Vec<(f32, f32, f32, f32)> {
    let cols = l.columns.max(1) as usize;
    let col_w = ((inner.w - l.gap * (cols as f32 - 1.0)) / cols as f32).max(0.0);
    let mut out = Vec::with_capacity(items.len());
    let mut y = inner.y;
    for row in items.chunks(cols) {
        // 행 높이: 높이 채우기가 아닌 자식 중 가장 큰 것 (모두 채우기면 그들의 지금 높이)
        let fixed_h = row.iter().filter(|it| !it.fill_h).map(|it| it.h).fold(0.0, f32::max);
        let rh = if row.iter().all(|it| it.fill_h) {
            row.iter().map(|it| it.h).fold(0.0, f32::max)
        } else {
            fixed_h
        };
        for (k, it) in row.iter().enumerate() {
            let w = if it.fill_w { col_w } else { it.w };
            let h = if it.fill_h { rh } else { it.h };
            let ox = match l.justify {
                _ if it.fill_w => 0.0,
                LayoutJustify::Center => (col_w - w) / 2.0,
                LayoutJustify::End => col_w - w,
                LayoutJustify::Start | LayoutJustify::SpaceBetween => 0.0,
            };
            let oy = match l.align {
                _ if it.fill_h => 0.0,
                LayoutAlign::Start => 0.0,
                LayoutAlign::Center => (rh - h) / 2.0,
                LayoutAlign::End => rh - h,
            };
            out.push((inner.x + k as f32 * (col_w + l.gap) + ox, y + oy, w, h));
        }
        y += rh + l.cross_gap;
    }
    out
}

fn round2(v: f32) -> f32 {
    (v * 100.0).round() / 100.0
}

fn same(a: &Frame, b: &Frame) -> bool {
    (a.x - b.x).abs() < 0.005 && (a.y - b.y).abs() < 0.005 && (a.w - b.w).abs() < 0.005 && (a.h - b.h).abs() < 0.005
}

/// 슬라이드 하나의 오토 레이아웃 결과: 바뀌어야 할 frame 목록.
pub fn layout_slide(slide: &Slide) -> Vec<(Id, Frame)> {
    let tree = Tree::new(slide);
    let mut out = vec![];
    for (i, el) in slide.elements.iter().enumerate() {
        if tree.is_flow_child(i) || tree.layout(i).is_none() {
            continue;
        }
        // 맨 바깥 프레임: 위치는 그대로, "내용에 맞춤" 축만 크기를 다시 잰다
        let (w, h) = tree.measure(i);
        let f = Frame { w, h, ..el.frame };
        tree.place(i, f, &mut out);
    }
    out
}

/// 문서 전체(슬라이드·레이아웃) 오토 레이아웃. 바뀌어야 할 frame 목록.
pub fn relayout(doc: &Presentation) -> Vec<(Id, Frame)> {
    let mut out = vec![];
    for s in doc.all_slides() {
        if s.elements
            .iter()
            .any(|e| matches!(&e.content, Content::Frame(fc) if fc.layout.is_active()))
        {
            out.extend(layout_slide(s));
        }
    }
    out
}

/// 프레임 자식 목록 정리: 같은 슬라이드에 없는 요소·자기 자신·중복·다른 프레임이 가진 요소는 뺀다.
/// (붙여넣기·복제로 들어온 프레임이 남의 자식을 가로채지 않게)
pub fn sanitize_children(slide: &Slide, frame_id: &str, children: &mut Vec<Id>) {
    let on_slide: HashSet<&str> = slide.elements.iter().map(|e| e.id.as_str()).collect();
    let mut taken: HashSet<&str> = HashSet::new();
    for e in &slide.elements {
        if e.id == frame_id {
            continue;
        }
        if let Content::Frame(fc) = &e.content {
            taken.extend(fc.children.iter().map(String::as_str));
        }
    }
    let mut seen = HashSet::new();
    children.retain(|c| c != frame_id && on_slide.contains(c.as_str()) && !taken.contains(c.as_str()) && seen.insert(c.clone()));
}
