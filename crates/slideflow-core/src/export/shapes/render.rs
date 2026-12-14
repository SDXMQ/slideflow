//! 도형 SVG 렌더링, 클리핑 경로, 편집 핸들 정보 및 카탈로그 생성.

use std::f32::consts::PI;
use std::fmt::Write as _;

use crate::export::html::{color, esc_attr, num};
use crate::model::{BorderStyle, Content, Element, Fill, GradientShape, ImageFit, PathContent, ShapeKind};

use super::geom::{defaults, geom};
use super::{Geom, Handle, Part, PartKind};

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

/// 사용자 경로 도형의 기하: 닫힌 하위 경로는 채우기, 열린 하위 경로는 선.
pub fn path_geom(p: &PathContent, w: f32, h: f32) -> Geom {
    let (closed, open) = p.svg_d(w, h);
    let mut parts = vec![];
    if !closed.is_empty() {
        parts.push(Part {
            d: closed,
            kind: PartKind::Fill,
            evenodd: p.evenodd,
            tip: None,
        });
    }
    if !open.is_empty() {
        parts.push(Part {
            d: open,
            kind: PartKind::Stroke,
            evenodd: false,
            tip: None,
        });
    }
    Geom { parts, handles: vec![] }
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
    let (st, f, el_id) = (&el.style, &el.frame, el.id.as_str());
    let (g, flip_h, flip_v) = match &el.content {
        Content::Shape {
            shape: kind,
            adjust,
            flip_h,
            flip_v,
        } => (geom(*kind, f.w, f.h, adjust), *flip_h, *flip_v),
        Content::Path(p) => (path_geom(p, f.w, f.h), false, false),
        _ => return,
    };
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
