//! 도형 → 경로 변환(점 편집)과 도형 병합 (합치기·결합·조각·교차·빼기).
//!
//! 도형의 윤곽은 내보내기와 같은 기하(`export::shapes::geom`)에서 얻는다. 병합은 윤곽을 슬라이드
//! 좌표의 다각형으로 펴서(회전·뒤집기 반영) 다각형 불리언 연산을 한 뒤, 결과를 경로 도형으로 만든다.

use i_overlay::core::fill_rule::FillRule;
use i_overlay::core::overlay_rule::OverlayRule;
use i_overlay::float::single::SingleFloatOverlay;
use kurbo::{Affine, BezPath, PathEl, Point, Vec2};
use serde::{Deserialize, Serialize};

use crate::command::Command;
use crate::export::shapes::{PartKind, geom};
use crate::model::{Content, Element, Frame, Id, PathContent, PathNode, Presentation, ShapeKind, SubPath};

/// 다섯 가지 도형 병합 연산 방식.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MergeOp {
    /// 합치기: 모두 덮는 영역
    Union,
    /// 결합: 홀수 번 덮인 영역 (겹친 곳은 구멍)
    Combine,
    /// 조각: 겹침으로 나뉜 영역마다 따로
    Fragment,
    /// 교차: 모두 겹친 영역
    Intersect,
    /// 빼기: 첫 도형에서 나머지를 뺀 영역
    Subtract,
}

/// 곡선을 펼 때 허용 오차 (px)
const FLATTEN_TOL: f64 = 0.25;
/// 조각 연산에 넣을 수 있는 도형 수 (영역 수가 빨리 늘어난다)
const FRAGMENT_MAX: usize = 12;

type Contour = Vec<[f64; 2]>;
type Contours = Vec<Contour>;

/// 요소 윤곽 (요소 안 px 좌표, 뒤집기 반영). (닫힌 것인지, 경로) 목록과 짝홀 채우기 여부.
fn local_paths(el: &Element) -> Option<(Vec<(bool, BezPath)>, bool)> {
    let (w, h) = (el.frame.w, el.frame.h);
    match &el.content {
        Content::Shape {
            shape,
            adjust,
            flip_h,
            flip_v,
        } => {
            let g = geom(*shape, w, h, adjust);
            let mut out = vec![];
            let mut evenodd = false;
            // CSS 로 그리는 사각형의 모서리 반경
            if *shape == ShapeKind::Rect && adjust.is_empty() && el.style.radius > 0.0 {
                let r = (el.style.radius as f64).min(w as f64 / 2.0).min(h as f64 / 2.0);
                let rr = kurbo::RoundedRect::new(0.0, 0.0, w as f64, h as f64, r);
                out.push((true, kurbo::Shape::to_path(&rr, 0.1)));
                return Some((out, false));
            }
            for p in &g.parts {
                let closed = match p.kind {
                    PartKind::Fill | PartKind::FillOnly | PartKind::Shade(_) => true,
                    PartKind::Stroke => false,
                    PartKind::Head | PartKind::Icon | PartKind::IconLine(_) => continue,
                };
                let Ok(mut bp) = BezPath::from_svg(&p.d) else { continue };
                if *flip_h || *flip_v {
                    let (sx, tx) = if *flip_h { (-1.0, w as f64) } else { (1.0, 0.0) };
                    let (sy, ty) = if *flip_v { (-1.0, h as f64) } else { (1.0, 0.0) };
                    bp.apply_affine(Affine::new([sx, 0.0, 0.0, sy, tx, ty]));
                }
                evenodd |= closed && p.evenodd;
                out.push((closed, bp));
            }
            Some((out, evenodd))
        }
        Content::Path(pc) => {
            let mut out = vec![];
            for sp in &pc.subpaths {
                let mut bp = BezPath::new();
                let pt = |x: f32, y: f32| Point::new((x * w) as f64, (y * h) as f64);
                let first = sp.nodes[0];
                bp.move_to(pt(first.x, first.y));
                let seg = |bp: &mut BezPath, a: &PathNode, b: &PathNode| match (a.cout, b.cin) {
                    (None, None) => bp.line_to(pt(b.x, b.y)),
                    (c1, c2) => {
                        let c1 = c1.unwrap_or([a.x, a.y]);
                        let c2 = c2.unwrap_or([b.x, b.y]);
                        bp.curve_to(pt(c1[0], c1[1]), pt(c2[0], c2[1]), pt(b.x, b.y))
                    }
                };
                for pair in sp.nodes.windows(2) {
                    seg(&mut bp, &pair[0], &pair[1]);
                }
                if sp.closed {
                    seg(&mut bp, &sp.nodes[sp.nodes.len() - 1], &first);
                    bp.close_path();
                }
                out.push((sp.closed, bp));
            }
            Some((out, pc.evenodd))
        }
        _ => None,
    }
}

fn near(a: Point, b: Point) -> bool {
    (a - b).hypot() < 1e-3
}

/// 베지어 경로 → 하위 경로 (px). closed_hint: Z 없이 끝난 하위 경로도 닫힌 것으로 (채우는 부분)
fn subpaths_of(bp: &BezPath, closed_hint: bool) -> Vec<SubPath> {
    let mut subs: Vec<SubPath> = vec![];
    let mut cur: Vec<PathNode> = vec![];
    let p2 = |p: Point| [p.x as f32, p.y as f32];
    let node = |p: Point| PathNode::at(p.x as f32, p.y as f32);
    let finish = |subs: &mut Vec<SubPath>, cur: &mut Vec<PathNode>, closed: bool| {
        let mut nodes = std::mem::take(cur);
        if closed && nodes.len() > 1 {
            let (f, l) = (nodes[0], nodes[nodes.len() - 1]);
            // 닫는 선이 처음 점으로 돌아온 경우 마지막 점을 처음 점에 합친다
            if (f.x - l.x).abs() < 1e-3 && (f.y - l.y).abs() < 1e-3 {
                nodes[0].cin = l.cin;
                nodes.pop();
            }
        }
        if nodes.len() >= 2 {
            subs.push(SubPath { nodes, closed });
        }
    };
    let mut last = Point::ZERO;
    for el in bp.elements() {
        match *el {
            PathEl::MoveTo(p) => {
                finish(&mut subs, &mut cur, closed_hint);
                cur.push(node(p));
                last = p;
            }
            PathEl::LineTo(p) => {
                if !near(p, last) {
                    cur.push(node(p));
                }
                last = p;
            }
            PathEl::QuadTo(c, p) => {
                let c1 = last + (c - last) * (2.0 / 3.0);
                let c2 = p + (c - p) * (2.0 / 3.0);
                if let Some(n) = cur.last_mut() {
                    n.cout = Some(p2(c1));
                }
                cur.push(PathNode {
                    cin: Some(p2(c2)),
                    ..node(p)
                });
                last = p;
            }
            PathEl::CurveTo(c1, c2, p) => {
                if let Some(n) = cur.last_mut() {
                    n.cout = Some(p2(c1));
                }
                cur.push(PathNode {
                    cin: Some(p2(c2)),
                    ..node(p)
                });
                last = p;
            }
            PathEl::ClosePath => finish(&mut subs, &mut cur, true),
        }
    }
    finish(&mut subs, &mut cur, closed_hint);
    // 핸들이 일직선이면 부드러운 점
    for sp in &mut subs {
        for n in &mut sp.nodes {
            if let (Some(a), Some(b)) = (n.cin, n.cout) {
                let u = Vec2::new((n.x - a[0]) as f64, (n.y - a[1]) as f64);
                let v = Vec2::new((b[0] - n.x) as f64, (b[1] - n.y) as f64);
                let (lu, lv) = (u.hypot(), v.hypot());
                n.smooth = lu > 1e-6 && lv > 1e-6 && (u.cross(v) / (lu * lv)).abs() < 0.02 && u.dot(v) > 0.0;
            }
        }
    }
    subs
}

/// px 하위 경로를 w×h 기준 비율 좌표로
fn normalize(subs: Vec<SubPath>, w: f32, h: f32, x0: f32, y0: f32) -> Vec<SubPath> {
    let (w, h) = (if w.abs() < 1e-6 { 1.0 } else { w }, if h.abs() < 1e-6 { 1.0 } else { h });
    let r = |v: f32| (v * 10000.0).round() / 10000.0;
    let f = |p: [f32; 2]| [r((p[0] - x0) / w), r((p[1] - y0) / h)];
    subs.into_iter()
        .map(|sp| SubPath {
            closed: sp.closed,
            nodes: sp
                .nodes
                .into_iter()
                .map(|n| {
                    let [x, y] = f([n.x, n.y]);
                    PathNode {
                        x,
                        y,
                        cin: n.cin.map(f),
                        cout: n.cout.map(f),
                        smooth: n.smooth,
                    }
                })
                .collect(),
        })
        .collect()
}

/// 도형·경로 도형의 모양을 경로 도형 내용으로 (점 편집을 시작할 때). 다른 요소는 None.
pub fn outline(el: &Element) -> Option<PathContent> {
    let (paths, evenodd) = local_paths(el)?;
    let subs: Vec<SubPath> = paths.iter().flat_map(|(c, bp)| subpaths_of(bp, *c)).collect();
    if subs.is_empty() {
        return None;
    }
    let subpaths = normalize(subs, el.frame.w, el.frame.h, 0.0, 0.0);
    Some(PathContent { subpaths, evenodd })
}

/// 요소의 채워지는 영역 (슬라이드 좌표 다각형, 방향 정리됨: 바깥 반시계·구멍 시계)
fn region(el: &Element) -> Contours {
    let Some((paths, evenodd)) = local_paths(el) else { return vec![] };
    let f = &el.frame;
    let (cx, cy) = ((f.w / 2.0) as f64, (f.h / 2.0) as f64);
    let to_slide = Affine::translate(((f.x as f64) + cx, (f.y as f64) + cy))
        * Affine::rotate((f.rotation as f64).to_radians())
        * Affine::translate((-cx, -cy));
    let mut contours: Contours = vec![];
    for (closed, bp) in paths {
        if !closed {
            continue;
        }
        let mut cur: Contour = vec![];
        kurbo::flatten(to_slide * bp, FLATTEN_TOL, |el| match el {
            PathEl::MoveTo(p) => {
                if cur.len() > 2 {
                    contours.push(std::mem::take(&mut cur));
                }
                cur.clear();
                cur.push([p.x, p.y]);
            }
            PathEl::LineTo(p) => cur.push([p.x, p.y]),
            PathEl::ClosePath => {
                if cur.len() > 2 {
                    contours.push(std::mem::take(&mut cur));
                }
                cur.clear();
            }
            _ => {}
        });
        if cur.len() > 2 {
            contours.push(cur);
        }
    }
    let fill = if evenodd { FillRule::EvenOdd } else { FillRule::NonZero };
    flat(contours.overlay(&Contours::new(), OverlayRule::Subject, fill))
}

fn flat(shapes: Vec<Vec<Contour>>) -> Contours {
    shapes.into_iter().flatten().collect()
}

fn op(a: &Contours, b: &Contours, rule: OverlayRule) -> Contours {
    flat(a.overlay(b, rule, FillRule::NonZero))
}

/// 영역 → 따로 떨어진 도형들 (바깥선 + 구멍)
fn split(c: &Contours) -> Vec<Contours> {
    c.overlay(&Contours::new(), OverlayRule::Subject, FillRule::NonZero)
}

/// 영역 → (frame, 경로 내용). 비면 None.
fn to_path(c: &Contours) -> Option<(Frame, PathContent)> {
    let pts = c.iter().flatten();
    let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for p in pts {
        x0 = x0.min(p[0]);
        y0 = y0.min(p[1]);
        x1 = x1.max(p[0]);
        y1 = y1.max(p[1]);
    }
    if x0 > x1 || (x1 - x0) * (y1 - y0) < 0.5 {
        return None;
    }
    let frame = Frame {
        x: x0 as f32,
        y: y0 as f32,
        w: (x1 - x0) as f32,
        h: (y1 - y0) as f32,
        rotation: 0.0,
    };
    let subs = c
        .iter()
        .filter(|ct| ct.len() > 2)
        .map(|ct| SubPath {
            nodes: ct.iter().map(|p| PathNode::at(p[0] as f32, p[1] as f32)).collect(),
            closed: true,
        })
        .collect();
    let subpaths = normalize(subs, frame.w, frame.h, frame.x, frame.y);
    Some((frame, PathContent { subpaths, evenodd: true }))
}

/// 병합 결과 영역들 (조각은 여러 개, 나머지는 하나)
fn merged(regions: &[Contours], how: MergeOp) -> Vec<Contours> {
    let (first, rest) = regions.split_first().expect("도형 둘 이상");
    match how {
        MergeOp::Union => vec![rest.iter().fold(first.clone(), |a, b| op(&a, b, OverlayRule::Union))],
        MergeOp::Combine => vec![rest.iter().fold(first.clone(), |a, b| op(&a, b, OverlayRule::Xor))],
        MergeOp::Intersect => vec![rest.iter().fold(first.clone(), |a, b| op(&a, b, OverlayRule::Intersect))],
        MergeOp::Subtract => {
            let others = rest.iter().skip(1).fold(rest[0].clone(), |a, b| op(&a, b, OverlayRule::Union));
            vec![op(first, &others, OverlayRule::Difference)]
        }
        MergeOp::Fragment => {
            // 도형을 하나씩 더하며 기존 조각을 겹친 부분·안 겹친 부분으로 나눈다
            let mut pieces = vec![first.clone()];
            let mut covered = first.clone();
            for b in rest {
                let mut next = vec![];
                for p in &pieces {
                    next.push(op(p, b, OverlayRule::Intersect));
                    next.push(op(p, b, OverlayRule::Difference));
                }
                next.push(op(b, &covered, OverlayRule::Difference));
                covered = op(&covered, b, OverlayRule::Union);
                pieces = next.into_iter().filter(|c| !c.is_empty()).collect();
            }
            pieces.iter().flat_map(split).collect()
        }
    }
}

/// 도형 병합 커맨드 (Undo 1단계). `ids` 의 첫 요소가 결과를 이어받는다 (id·서식·애니메이션·쌓임 순서),
/// 조각으로 생긴 나머지 영역은 첫 요소를 복제해 바로 위에 넣고, 다른 요소들은 지운다.
pub fn merge_command(doc: &Presentation, ids: &[Id], how: MergeOp) -> Result<Command, String> {
    if ids.len() < 2 {
        return Err("도형을 두 개 이상 선택하세요".into());
    }
    if how == MergeOp::Fragment && ids.len() > FRAGMENT_MAX {
        return Err(format!("조각은 도형 {FRAGMENT_MAX}개까지 할 수 있습니다"));
    }
    let slide = doc
        .slides
        .iter()
        .find(|s| s.elements.iter().any(|e| e.id == ids[0]))
        .ok_or("요소를 찾을 수 없습니다")?;
    let mut els = vec![];
    for id in ids {
        let el = slide
            .elements
            .iter()
            .find(|e| &e.id == id)
            .ok_or("같은 슬라이드의 도형만 병합할 수 있습니다")?;
        if !matches!(el.content, Content::Shape { .. } | Content::Path(_)) {
            return Err("도형만 병합할 수 있습니다".into());
        }
        els.push(el);
    }
    let regions: Vec<Contours> = els.iter().map(|e| region(e)).collect();
    if regions.iter().any(|r| r.is_empty()) {
        return Err("채워진 모양이 없는 도형(선 등)은 병합할 수 없습니다".into());
    }
    let results: Vec<(Frame, PathContent)> = merged(&regions, how).iter().filter_map(to_path).collect();
    if results.is_empty() {
        return Err("겹치는 부분이 없어 결과가 비었습니다".into());
    }
    let first = els[0];
    let pos = slide.elements.iter().position(|e| e.id == first.id).unwrap_or(0);
    let mut commands = vec![
        Command::SetContent {
            element_id: first.id.clone(),
            content: Content::Path(results[0].1.clone()),
        },
        Command::SetFrames {
            frames: vec![(first.id.clone(), results[0].0)],
        },
    ];
    for (k, (frame, content)) in results.iter().enumerate().skip(1) {
        let mut el = first.clone();
        el.id = String::new();
        el.frame = *frame;
        el.content = Content::Path(content.clone());
        commands.push(Command::InsertElement {
            slide_id: slide.id.clone(),
            index: Some(pos + k),
            element: el,
        });
    }
    for el in &els[1..] {
        commands.push(Command::DeleteElement { element_id: el.id.clone() });
    }
    Ok(Command::Batch { commands })
}
