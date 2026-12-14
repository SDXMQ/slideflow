//! 사용자 경로 도형 (자유형·곡선·점 편집·도형 병합 결과).
//!
//! 좌표는 요소 frame 기준 비율(0~1)이라 크기를 바꾸면 모양이 함께 늘어난다. 곡선 핸들은 frame 밖으로
//! 나갈 수 있다. 닫힌 하위 경로는 채우기 + 테두리, 열린 하위 경로는 선으로 그린다.

use serde::{Deserialize, Serialize};

/// 경로 꼭짓점. `cin`·`cout` 은 이 점으로 들어오는·나가는 곡선 핸들 (없으면 직선).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathNode {
    pub x: f32,
    pub y: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cin: Option<[f32; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cout: Option<[f32; 2]>,
    /// 부드러운 점: 한쪽 핸들을 끌면 반대쪽도 일직선을 유지한다 (편집 화면 동작).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub smooth: bool,
}

impl PathNode {
    pub fn at(x: f32, y: f32) -> Self {
        Self {
            x,
            y,
            cin: None,
            cout: None,
            smooth: false,
        }
    }
}

/// 하위 경로 하나 (펜을 떼지 않고 그린 한 줄기).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubPath {
    pub nodes: Vec<PathNode>,
    #[serde(default)]
    pub closed: bool,
}

/// 사용자 경로 도형 내용.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathContent {
    pub subpaths: Vec<SubPath>,
    /// 짝홀 채우기 (겹친 부분을 구멍으로). 도형 결합 결과에 쓴다.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub evenodd: bool,
}

/// 한 도형의 하위 경로·꼭짓점 수 한도 (저장 파일·렌더 크기 보호)
pub const PATH_MAX_SUBPATHS: usize = 256;
pub const PATH_MAX_NODES: usize = 20_000;
/// 비율 좌표 한도 (핸들이 frame 밖으로 나가는 정도)
const PATH_COORD_LIMIT: f32 = 1000.0;

impl PathContent {
    pub fn validate(&self) -> Result<(), String> {
        if self.subpaths.is_empty() || self.subpaths.len() > PATH_MAX_SUBPATHS {
            return Err("경로 도형의 하위 경로 수가 올바르지 않음".into());
        }
        let mut total = 0usize;
        for sp in &self.subpaths {
            if sp.nodes.len() < 2 {
                return Err("하위 경로에는 점이 두 개 이상 있어야 함".into());
            }
            total += sp.nodes.len();
            let ok = |v: f32| v.is_finite() && v.abs() <= PATH_COORD_LIMIT;
            for n in &sp.nodes {
                let hs = n.cin.iter().chain(n.cout.iter());
                if !ok(n.x) || !ok(n.y) || hs.into_iter().any(|h| !ok(h[0]) || !ok(h[1])) {
                    return Err("경로 좌표가 올바르지 않음".into());
                }
            }
        }
        if total > PATH_MAX_NODES {
            return Err("경로 도형의 점이 너무 많음".into());
        }
        Ok(())
    }

    /// 닫힌 하위 경로가 하나라도 있으면 채우는 도형
    pub fn has_fill(&self) -> bool {
        self.subpaths.iter().any(|s| s.closed)
    }

    /// w×h px 로 늘린 SVG 경로. (닫힌 것, 열린 것) 따로.
    pub fn svg_d(&self, w: f32, h: f32) -> (String, String) {
        use std::fmt::Write as _;
        let n = crate::export::html::num;
        let (mut closed, mut open) = (String::new(), String::new());
        for sp in &self.subpaths {
            let out = if sp.closed { &mut closed } else { &mut open };
            let Some(first) = sp.nodes.first() else { continue };
            if !out.is_empty() {
                out.push(' ');
            }
            let _ = write!(out, "M{} {}", n(first.x * w), n(first.y * h));
            let seg = |out: &mut String, a: &PathNode, b: &PathNode| {
                if a.cout.is_none() && b.cin.is_none() {
                    let _ = write!(out, " L{} {}", n(b.x * w), n(b.y * h));
                } else {
                    let c1 = a.cout.unwrap_or([a.x, a.y]);
                    let c2 = b.cin.unwrap_or([b.x, b.y]);
                    let _ = write!(
                        out,
                        " C{} {} {} {} {} {}",
                        n(c1[0] * w),
                        n(c1[1] * h),
                        n(c2[0] * w),
                        n(c2[1] * h),
                        n(b.x * w),
                        n(b.y * h)
                    );
                }
            };
            for pair in sp.nodes.windows(2) {
                seg(out, &pair[0], &pair[1]);
            }
            if sp.closed {
                let (last, first) = (sp.nodes[sp.nodes.len() - 1], sp.nodes[0]);
                if last.cout.is_some() || first.cin.is_some() {
                    seg(out, &last, &first);
                }
                out.push_str(" Z");
            }
        }
        (closed, open)
    }
}
