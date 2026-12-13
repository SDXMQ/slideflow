//! 슬라이드 배경·요소 프레임·채우기·테두리·그림자·효과 스타일 모델.

use serde::{Deserialize, Serialize};

use super::{Color, Easing, Id, MotionKeyframe, MotionKind, TextEffectKind, half, one};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Background {
    Solid {
        color: Color,
    },
    /// `shape` 가 `radial` 이면 방사형 (가운데에서 퍼짐, `angle` 은 쓰지 않음).
    /// 타입 이름은 옛 파일과 맞추려고 그대로 둔다 (옛 버전은 `shape` 를 무시하고 선형으로 그린다).
    LinearGradient {
        angle: f32,
        stops: Vec<GradientStop>,
        #[serde(default, skip_serializing_if = "GradientShape::is_linear")]
        shape: GradientShape,
    },
    Image {
        asset_id: Id,
    },
}

/// 그라데이션 종류.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GradientShape {
    #[default]
    Linear,
    /// 가운데에서 바깥으로 퍼지는 원형
    Radial,
}

impl GradientShape {
    pub fn is_linear(&self) -> bool {
        *self == GradientShape::Linear
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GradientStop {
    pub color: Color,
    /// 0.0 ~ 1.0
    pub offset: f32,
}

/// 그림 자르기. 원본 그림 너비·높이에 대한 비율로, 각 변에서 잘라 낼 만큼이다.
/// 음수면 그 변 바깥에 빈 곳을 둔다 (맞춤). 보이는 부분 = `1 - left - right` × `1 - top - bottom`.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageCrop {
    #[serde(default)]
    pub left: f32,
    #[serde(default)]
    pub top: f32,
    #[serde(default)]
    pub right: f32,
    #[serde(default)]
    pub bottom: f32,
}

impl ImageCrop {
    pub fn is_none(&self) -> bool {
        self.left == 0.0 && self.top == 0.0 && self.right == 0.0 && self.bottom == 0.0
    }

    /// 쓸 수 있는 값으로 정리한 (left, top, 보이는 너비 비율, 보이는 높이 비율).
    /// 자르지 않았거나 값이 망가졌으면 None.
    pub fn visible(&self) -> Option<(f32, f32, f32, f32)> {
        let f = |v: f32| if v.is_finite() { v.clamp(-4.0, 0.98) } else { 0.0 };
        let (l, t, r, b) = (f(self.left), f(self.top), f(self.right), f(self.bottom));
        let (vw, vh) = (1.0 - l - r, 1.0 - t - b);
        if (l == 0.0 && t == 0.0 && r == 0.0 && b == 0.0) || vw < 0.02 || vh < 0.02 {
            return None;
        }
        Some((l, t, vw, vh))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    /// 도(degree), 시계 방향.
    #[serde(default)]
    pub rotation: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Style {
    #[serde(default)]
    pub fill: Fill,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border: Option<Border>,
    #[serde(default)]
    pub radius: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<Shadow>,
    pub opacity: f32,
    #[serde(default)]
    pub blur: f32,
    #[serde(default)]
    pub backdrop_blur: f32,
}

impl Default for Style {
    fn default() -> Self {
        Self {
            fill: Fill::None,
            border: None,
            radius: 0.0,
            shadow: None,
            opacity: 1.0,
            blur: 0.0,
            backdrop_blur: 0.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Fill {
    #[default]
    None,
    Solid {
        color: Color,
    },
    /// `shape` 가 `radial` 이면 방사형 (`Background::LinearGradient` 와 같음).
    LinearGradient {
        angle: f32,
        stops: Vec<GradientStop>,
        #[serde(default, skip_serializing_if = "GradientShape::is_linear")]
        shape: GradientShape,
    },
    /// 그림 채우기 (도형·텍스트 상자). 도형 모양대로 잘린다.
    Image {
        asset_id: Id,
        #[serde(default)]
        fit: ImageFit,
    },
}

/// 그림 채우기 맞춤 방식 (CSS `object-fit`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ImageFit {
    /// 잘라서 꽉 채우기 (`cover`)
    #[default]
    Cover,
    /// 전체가 보이게 맞추기 (`contain`)
    Contain,
    /// 비율 무시하고 늘이기 (`fill`)
    Stretch,
}

impl ImageFit {
    pub fn css(self) -> &'static str {
        match self {
            ImageFit::Cover => "cover",
            ImageFit::Contain => "contain",
            ImageFit::Stretch => "fill",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Border {
    pub width: f32,
    pub color: Color,
    #[serde(default)]
    pub style: BorderStyle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BorderStyle {
    #[default]
    Solid,
    Dashed,
    Dotted,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shadow {
    pub x: f32,
    pub y: f32,
    pub blur: f32,
    #[serde(default)]
    pub spread: f32,
    pub color: Color,
}

/// HTML 전용 효과 프리셋. 런타임 CSS의 `sf-fx-*` 클래스와 `--sf-*` 변수로 내보낸다.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Effect {
    Glass {
        tint: Color,
        blur: f32,
    },
    /// `size`: 글로우 반경(px).
    Neon {
        color: Color,
        size: f32,
    },
    GradientText {
        angle: f32,
        stops: Vec<GradientStop>,
    },
    /// 글자 윤곽선 (`-webkit-text-stroke`).
    TextOutline {
        color: Color,
        width: f32,
    },
    /// 글자 그림자 (`text-shadow`).
    TextShadow {
        x: f32,
        y: f32,
        blur: f32,
        color: Color,
    },
    /// 상시 요소 모션 (둥실·맥박·글로우·회전·흔들림). `amount`: 0..1 세기, `speed`: 배속.
    Motion {
        kind: MotionKind,
        #[serde(default = "one")]
        speed: f32,
        #[serde(default = "half")]
        amount: f32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        color: Option<Color>,
    },
    /// 텍스트 효과. 요소가 화면에 나타날 때(슬라이드 진입 또는 등장 애니메이션 뒤) 1회 재생.
    TextEffect {
        kind: TextEffectKind,
        #[serde(default)]
        stagger_ms: u32,
        duration_ms: u32,
    },
    /// SVG 선(잉크 등)을 그려 나가듯 표시.
    DrawOn {
        duration_ms: u32,
    },
    /// 간단한 키프레임 (2~4개). x/y 는 원래 위치 기준 이동량(px).
    Keyframes {
        duration_ms: u32,
        #[serde(default)]
        repeat: bool,
        #[serde(default)]
        easing: Easing,
        frames: Vec<MotionKeyframe>,
    },
    /// 꺾은선 이동 경로. 점은 요소 원래 위치 기준 이동량 `[dx, dy]` (첫 점은 보통 `[0, 0]`).
    MotionPath {
        points: Vec<[f32; 2]>,
        duration_ms: u32,
        #[serde(default)]
        repeat: bool,
        #[serde(default)]
        auto_rotate: bool,
        #[serde(default)]
        easing: Easing,
    },
    /// 모프 전환 짝 맞춤 키. 연속한 두 슬라이드에서 같은 키끼리 위치·크기를 보간한다.
    MorphKey {
        key: String,
    },
    /// 마우스를 따라 3D 로 기울어짐 (최대 각도, 도).
    Tilt {
        max_deg: f32,
    },
    /// 반사 (아래쪽 거울상). `opacity`: 0..1 시작 투명도, `size`: 0..1 비치는 높이 비율, `gap`: 간격 px.
    Reflection {
        opacity: f32,
        size: f32,
        #[serde(default)]
        gap: f32,
    },
    /// 입체(돌출) 텍스트. `spin` 이면 천천히 좌우로 회전.
    Extrude {
        depth: f32,
        color: Color,
        #[serde(default)]
        spin: bool,
    },
    /// 그림 보정 (그림 서식 › 수정·색). 그림(`<img>`)에만 CSS `filter` 로 적용한다.
    /// 밝기·대비·채도는 -1..1 (0 이 원래 그림, 채도 -1 은 흑백), `hue` 는 색조 회전(도).
    PictureAdjust {
        #[serde(default)]
        brightness: f32,
        #[serde(default)]
        contrast: f32,
        #[serde(default)]
        saturation: f32,
        #[serde(default)]
        hue: f32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        recolor: Option<Recolor>,
    },
}

/// 그림 다시 칠하기.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Recolor {
    /// 회색조
    Grayscale,
    /// 세피아
    Sepia,
    /// 흑백 (두 색)
    BlackWhite,
    /// 희미하게 (워터마크)
    Washout,
    /// 색 반전
    Invert,
}

impl Effect {
    /// 그림 보정의 CSS `filter` 값. 보정이 없거나 원래 그대로면 None.
    pub fn picture_filter(effects: &[Effect]) -> Option<String> {
        let Effect::PictureAdjust {
            brightness,
            contrast,
            saturation,
            hue,
            recolor,
        } = effects.iter().find(|e| matches!(e, Effect::PictureAdjust { .. }))?
        else {
            return None;
        };
        let f = |v: f32| if v.is_finite() { v.clamp(-1.0, 1.0) } else { 0.0 };
        let n = crate::export::html::num;
        let mut parts: Vec<String> = Vec::new();
        match recolor {
            Some(Recolor::Grayscale) => parts.push("grayscale(1)".into()),
            Some(Recolor::Sepia) => parts.push("sepia(1)".into()),
            Some(Recolor::BlackWhite) => parts.push("grayscale(1) contrast(8)".into()),
            Some(Recolor::Washout) => parts.push("contrast(0.35) brightness(1.55)".into()),
            Some(Recolor::Invert) => parts.push("invert(1)".into()),
            None => {}
        }
        let (b, c, s) = (f(*brightness), f(*contrast), f(*saturation));
        if b != 0.0 {
            parts.push(format!("brightness({})", n(1.0 + b)));
        }
        if c != 0.0 {
            parts.push(format!("contrast({})", n(1.0 + c)));
        }
        if s != 0.0 {
            // 채도는 위쪽을 더 넓게: +1 이면 3배
            parts.push(format!("saturate({})", n(if s > 0.0 { 1.0 + 2.0 * s } else { 1.0 + s })));
        }
        if hue.is_finite() && hue.rem_euclid(360.0) != 0.0 {
            parts.push(format!("hue-rotate({}deg)", n(hue.rem_euclid(360.0))));
        }
        (!parts.is_empty()).then(|| parts.join(" "))
    }
}
