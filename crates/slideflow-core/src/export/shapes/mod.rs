//! 도형 기하. 도형 종류·크기·조절값 → SVG 경로 조각과 조절 핸들.
//!
//! - 모든 도형은 요소 크기(px) 좌표로 그린다 (`viewBox="0 0 w h"`).
//! - 조절값(`adjust`)은 도형마다 뜻이 다르다. 보통 짧은 변(`s = min(w, h)`)에 대한 비율이고,
//!   각도는 도(0 = 오른쪽, 시계 방향). 빠진 값은 기본값, 범위를 벗어나면 잘라 쓴다.
//! - 핸들은 편집 화면의 노란 점. 선분 위를 움직이는 값([`Handle::L`]), 두 값을 함께 움직이는 점
//!   ([`Handle::Xy`]), 각도([`Handle::A`]) 세 가지라 UI 는 도형을 몰라도 끌기를 값으로 바꿀 수 있다.
//! - 모양은 이 프로젝트에서 새로 그린 것이다.

use serde::Serialize;

mod geom;
mod render;

pub use geom::*;
pub use render::*;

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
pub(super) enum Map {
    Id,
    /// x → W - x
    Mx(f32),
    /// (x, y) → (y, x)
    T,
    /// (x, y) → (y, W - x)  (오른쪽 → 위)
    Tm(f32),
}

impl Map {
    pub(super) fn ap(self, x: f32, y: f32) -> (f32, f32) {
        match self {
            Map::Id => (x, y),
            Map::Mx(w) => (w - x, y),
            Map::T => (y, x),
            Map::Tm(w) => (y, w - x),
        }
    }
    pub(super) fn mirror(self) -> bool {
        matches!(self, Map::Mx(_) | Map::T)
    }
    pub(super) fn swap(self) -> bool {
        matches!(self, Map::T | Map::Tm(_))
    }
}

/// 화살촉 기본 길이 (px). 렌더러는 선 굵기에 따라 경로를 다시 만들지 않고 이 크기를 쓴다
pub const HEAD_UNIT: f32 = 18.0;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Content, Element, ShapeKind};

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
