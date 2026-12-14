//! 요소 콘텐츠·도형 종류·잉크·리치텍스트 모델.

use serde::{Deserialize, Serialize};

use super::{Color, FrameContent, Id, ImageCrop, one};
use crate::objects::*;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Content {
    Text(TextContent),
    /// 도형. `adjust`: 도형별 조절값 (곡률·화살촉 크기 등, export/shapes.rs). 비면 기본값.
    Shape {
        shape: ShapeKind,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        adjust: Vec<f32>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        flip_h: bool,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        flip_v: bool,
    },
    /// 사용자 경로 도형 (자유형·점 편집·도형 병합). 채우기·테두리는 도형과 같이 `Style` 을 쓴다.
    Path(super::PathContent),
    Image {
        asset_id: Id,
        #[serde(default)]
        alt: String,
        /// 자르기 (원본 그림 대비 비율). 모두 0 이면 자르지 않고 frame 을 덮도록 맞춘다.
        #[serde(default, skip_serializing_if = "ImageCrop::is_none")]
        crop: ImageCrop,
        /// 도형에 맞춰 자르기: 이 도형 모양으로 그림을 오린다.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mask: Option<ShapeKind>,
        /// 장식용 그림 여부 (스크린 리더에서 숨김: `alt=""` + `aria-hidden="true"`).
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        decorative: bool,
    },
    /// 손그림(잉크). 점 좌표는 `0..view_width × 0..view_height` 공간이며, 내보낼 때
    /// SVG `viewBox` 로 쓰고 `preserveAspectRatio="none"` 으로 frame 에 늘린다.
    /// 따라서 리사이즈하면 선 굵기도 같이 늘어난다 (생성 시 view = frame 크기).
    Ink {
        view_width: f32,
        view_height: f32,
        strokes: Vec<Stroke>,
    },
    /// 선 아이콘 (24x24 viewBox). `nodes` 는 허용된 SVG 도형 태그만 담고, 내보낼 때 다시 검증한다.
    Icon {
        #[serde(default)]
        name: String,
        nodes: Vec<SvgNode>,
        color: Color,
        #[serde(default = "default_icon_stroke")]
        stroke_width: f32,
    },
    Video {
        asset_id: Id,
        #[serde(default)]
        media: MediaOptions,
    },
    Audio {
        asset_id: Id,
        #[serde(default)]
        media: MediaOptions,
    },
    Table(TableContent),
    Chart(ChartContent),
    Diagram(DiagramContent),
    Equation(EquationContent),
    Model3d(Model3dContent),
    /// 프레임 (프론트엔드 모드 컨테이너, 오토 레이아웃)
    Frame(FrameContent),
    /// 확대/축소: 다른 슬라이드(또는 구역)의 축소판. 쇼에서 누르면 그 슬라이드로 확대해 넘어간다.
    Zoom(ZoomContent),
}

/// 확대/축소 개체 (슬라이드 확대·구역 확대·요약 확대).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoomContent {
    /// 확대해 갈 슬라이드. 구역 확대면 그 구역의 첫 슬라이드.
    pub slide_id: Id,
    /// 구역 확대: 구역 끝까지 보여 준 뒤 돌아온다 (아니면 그 슬라이드 하나만).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub section: bool,
    /// 다 보면 이 개체가 있는 슬라이드로 돌아오기
    #[serde(default = "zoom_return_default")]
    pub return_to_zoom: bool,
}

fn zoom_return_default() -> bool {
    true
}

impl ZoomContent {
    pub fn validate(&self) -> Result<(), String> {
        if self.slide_id.is_empty() || self.slide_id.len() > 200 {
            return Err("확대/축소 대상 슬라이드 id 가 올바르지 않음".into());
        }
        Ok(())
    }
}

fn default_icon_stroke() -> f32 {
    2.0
}

/// 아이콘 SVG 의 도형 하나 (`path`, `circle` ...). 속성은 이름 → 값.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SvgNode {
    pub tag: String,
    #[serde(default)]
    pub attrs: std::collections::BTreeMap<String, String>,
}

/// 비디오/오디오 재생 옵션.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaOptions {
    /// 슬라이드가 나타나면 자동 재생 (발표 런타임).
    #[serde(default)]
    pub autoplay: bool,
    #[serde(default, rename = "loop")]
    pub looping: bool,
    /// 트리밍: 이 시각(ms)부터 재생한다.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub trim_start_ms: u32,
    /// 트리밍: 이 시각(ms)에서 끝낸다. 없으면 파일 끝까지.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trim_end_ms: Option<u32>,
    /// 페이드 인 길이 (ms, 소리가 0 에서 커진다).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub fade_in_ms: u32,
    /// 페이드 아웃 길이 (ms, 끝나기 전에 소리가 0 으로 줄어든다).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub fade_out_ms: u32,
    /// 볼륨 0..=100 (없으면 100). 0 이면 음소거.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<u8>,
    /// 책갈피: 재생이 이 시각에 닿으면 트리거 애니메이션을 시작할 수 있다.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bookmarks: Vec<MediaBookmark>,
}

fn is_zero(v: &u32) -> bool {
    *v == 0
}

/// 미디어 책갈피.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaBookmark {
    /// 요소 안에서 고유한 id (영숫자·`-`·`_`, 64자 이하). 애니메이션 `triggerMark` 가 가리킨다.
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub time_ms: u32,
}

/// 미디어 길이 상한 (24시간).
const MEDIA_MAX_MS: u32 = 86_400_000;

impl MediaOptions {
    pub fn validate(&self) -> Result<(), String> {
        if self.trim_start_ms > MEDIA_MAX_MS || self.trim_end_ms.is_some_and(|e| e > MEDIA_MAX_MS) {
            return Err("트리밍 시각이 너무 큽니다".into());
        }
        if self.trim_end_ms.is_some_and(|e| e <= self.trim_start_ms) {
            return Err("트리밍 끝은 시작보다 뒤여야 합니다".into());
        }
        if self.fade_in_ms > 600_000 || self.fade_out_ms > 600_000 {
            return Err("페이드 길이는 10분 이하여야 합니다".into());
        }
        if self.volume.is_some_and(|v| v > 100) {
            return Err("볼륨은 0~100 입니다".into());
        }
        if self.bookmarks.len() > 200 {
            return Err("책갈피는 200개까지입니다".into());
        }
        let mut ids = std::collections::HashSet::new();
        for b in &self.bookmarks {
            let id_ok = !b.id.is_empty() && b.id.len() <= 64 && b.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
            if !id_ok || !ids.insert(b.id.as_str()) {
                return Err(format!("책갈피 id 가 잘못됐습니다: {}", b.id));
            }
            if b.name.chars().count() > 200 || b.time_ms > MEDIA_MAX_MS {
                return Err("책갈피 이름이나 시각이 너무 깁니다".into());
            }
        }
        Ok(())
    }
}

/// 잉크 획 하나 (펜 누름 ~ 뗌).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stroke {
    /// `[x, y]` 목록 (잉크 view 좌표).
    pub points: Vec<[f32; 2]>,
    pub color: Color,
    /// 선 굵기 (view 좌표 px).
    pub width: f32,
    #[serde(default = "one")]
    pub opacity: f32,
    /// 형광펜 (반투명·곱하기 혼합).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub highlighter: bool,
}

macro_rules! shape_kinds {
    ($($k:ident),* $(,)?) => {
        /// 도형 종류. 기존 21 종 뒤에 새 종류를 붙인다 (직렬화 이름 = camelCase).
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub enum ShapeKind {
            $($k,)*
        }
        impl ShapeKind {
            pub const ALL: &'static [ShapeKind] = &[$(ShapeKind::$k,)*];
        }
    };
}

shape_kinds! {
    Rect,
    Ellipse,
    RoundRect,
    Triangle,
    RightTriangle,
    Diamond,
    Pentagon,
    Hexagon,
    Octagon,
    Star5,
    ArrowRight,
    ArrowLeft,
    ArrowUp,
    ArrowDown,
    Chevron,
    Parallelogram,
    Trapezoid,
    Plus,
    Heart,
    SpeechBubble,
    Line,
    Snip1Rect,
    Snip2SameRect,
    SnipRoundRect,
    Round1Rect,
    Round2SameRect,
    Round2DiagRect,
    Heptagon,
    Decagon,
    Dodecagon,
    Pie,
    Chord,
    Teardrop,
    Frame,
    HalfFrame,
    Corner,
    DiagStripe,
    Plaque,
    Can,
    Cube,
    Bevel,
    Donut,
    NoSmoking,
    BlockArc,
    FoldedCorner,
    SmileyFace,
    LightningBolt,
    Sun,
    Moon,
    Cloud,
    Arc,
    BracketPair,
    BracePair,
    LeftBracket,
    RightBracket,
    LeftBrace,
    RightBrace,
    StraightLine,
    LineArrow,
    LineDoubleArrow,
    ElbowConnector,
    ElbowArrow,
    ElbowDoubleArrow,
    CurvedConnector,
    CurvedArrow,
    CurvedDoubleArrow,
    LeftRightArrow,
    UpDownArrow,
    QuadArrow,
    LeftRightUpArrow,
    BentArrow,
    UturnArrow,
    LeftUpArrow,
    BentUpArrow,
    CurvedRightArrow,
    CurvedLeftArrow,
    CurvedUpArrow,
    CurvedDownArrow,
    StripedRightArrow,
    NotchedRightArrow,
    HomePlate,
    RightArrowCallout,
    LeftArrowCallout,
    UpArrowCallout,
    DownArrowCallout,
    LeftRightArrowCallout,
    QuadArrowCallout,
    CircularArrow,
    WedgeRectCallout,
    WedgeRoundRectCallout,
    WedgeEllipseCallout,
    CloudCallout,
    LineCallout1,
    LineCallout2,
    LineCallout3,
    AccentCallout1,
    AccentCallout2,
    AccentCallout3,
    MathPlus,
    MathMinus,
    MathMultiply,
    MathDivide,
    MathEqual,
    MathNotEqual,
    FlowProcess,
    FlowAlternateProcess,
    FlowDecision,
    FlowData,
    FlowPredefined,
    FlowInternalStorage,
    FlowDocument,
    FlowMultidocument,
    FlowTerminator,
    FlowPreparation,
    FlowManualInput,
    FlowManualOperation,
    FlowConnector,
    FlowOffpage,
    FlowCard,
    FlowPunchedTape,
    FlowSummingJunction,
    FlowOr,
    FlowCollate,
    FlowSort,
    FlowExtract,
    FlowMerge,
    FlowStoredData,
    FlowDelay,
    FlowSequentialAccess,
    MagneticDisk,
    FlowDirectAccess,
    FlowDisplay,
    Explosion1,
    Explosion2,
    Star4,
    Star6,
    Star7,
    Star8,
    Star10,
    Star12,
    Star16,
    Star24,
    Star32,
    RibbonDown,
    RibbonUp,
    EllipseRibbonDown,
    EllipseRibbonUp,
    VerticalScroll,
    HorizontalScroll,
    Wave,
    DoubleWave,
    ActionBack,
    ActionForward,
    ActionBeginning,
    ActionEnd,
    ActionHome,
    ActionInfo,
    ActionReturn,
    ActionMovie,
    ActionDocument,
    ActionSound,
    ActionHelp,
    ActionBlank,
}

/// 스키마화된 리치텍스트 (Tiptap JSON 의 허용 하위집합에서 변환).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextContent {
    pub paragraphs: Vec<Paragraph>,
    #[serde(default)]
    pub vertical_align: VerticalAlign,
    /// 텍스트 상자 안쪽 여백 (px). None 이면 0.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inset: Option<Insets>,
    /// 넘칠 때 처리 (자동 맞춤).
    #[serde(default, skip_serializing_if = "AutoFit::is_none")]
    pub autofit: AutoFit,
}

/// 안쪽 여백 (px).
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Insets {
    #[serde(default)]
    pub left: f32,
    #[serde(default)]
    pub top: f32,
    #[serde(default)]
    pub right: f32,
    #[serde(default)]
    pub bottom: f32,
}

/// 텍스트 자동 맞춤.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AutoFit {
    /// 넘쳐도 그대로
    #[default]
    None,
    /// 넘치면 글자를 줄여 상자에 맞춤
    Shrink,
    /// 상자 높이를 글에 맞춤
    Resize,
}

impl AutoFit {
    pub fn is_none(&self) -> bool {
        *self == AutoFit::None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum VerticalAlign {
    #[default]
    Top,
    Middle,
    Bottom,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Paragraph {
    pub runs: Vec<Run>,
    #[serde(default)]
    pub align: TextAlign,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub list: Option<ListKind>,
    /// 줄 간격 (글자 크기의 배수, 예: 1.5). None 이면 기본값.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_height: Option<f32>,
    /// 목록 수준 (0 = 맨 바깥). 목록 문단에서만 쓴다.
    #[serde(default, skip_serializing_if = "is_zero_u8")]
    pub level: u8,
    /// 목록 표시: 글머리 기호는 글자 하나(예: "■"), 번호는 형식 이름(decimal, lowerAlpha, upperAlpha, lowerRoman, upperRoman, hangul, hangulConsonant).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub marker: Option<String>,
    /// 번호 목록 시작 번호 (이 문단이 새 목록을 열 때).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<u32>,
    /// 텍스트 앞 들여쓰기 (px)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub indent: Option<f32>,
    /// 첫 줄 들여쓰기 (px). 음수면 내어쓰기.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first_line: Option<f32>,
    /// 단락 앞 간격 (px). None 이면 기본값.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub space_before: Option<f32>,
    /// 단락 뒤 간격 (px). None 이면 기본값.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub space_after: Option<f32>,
}

fn is_zero_u8(v: &u8) -> bool {
    *v == 0
}

/// 목록 수준 최댓값 (0~8, 9 단계).
pub const MAX_LIST_LEVEL: u8 = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TextAlign {
    #[default]
    Left,
    Center,
    Right,
    Justify,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ListKind {
    Bullet,
    Ordered,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub text: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub bold: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub italic: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub underline: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Color>,
    /// px
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// 글꼴 굵기 100~900. 있으면 `bold` 보다 우선한다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight: Option<u16>,
    /// 자간 (em, 예: 0.05 = 글자 크기의 5%). 음수면 좁게.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub letter_spacing: Option<f32>,
    /// 취소선
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub strike: bool,
    /// 위/아래 첨자
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub script: Option<Script>,
    /// 텍스트 강조 색 (형광펜)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub highlight: Option<Color>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Script {
    Super,
    Sub,
}

impl Run {
    pub fn plain(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            ..Default::default()
        }
    }
}
