//! 프론트엔드 모드 웹 개발·오토 레이아웃·컴포넌트·디자인 토큰·반응형 모델.

use serde::{Deserialize, Serialize};

use super::{Frame, Id};

/// 반응형 중단점 종류. 데스크톱은 기본 슬라이드 그대로라 따로 없다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BreakpointKind {
    Tablet,
    Mobile,
}

impl BreakpointKind {
    pub fn as_str(self) -> &'static str {
        match self {
            BreakpointKind::Tablet => "tablet",
            BreakpointKind::Mobile => "mobile",
        }
    }
}

/// 중단점: 화면 너비가 `max_width` px 이하이면 스테이지를 `width`×`height` 로 바꾸고 재정의를 적용한다.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Breakpoint {
    pub kind: BreakpointKind,
    pub max_width: u32,
    pub width: f32,
    pub height: f32,
}

/// 중단점별 요소 재정의. 없는 값은 더 큰 중단점(태블릿) → 데스크톱 값을 따른다.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponsiveStyle {
    pub breakpoint: BreakpointKind,
    /// 위치·크기 (중단점 스테이지 좌표)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frame: Option<Frame>,
    /// 이 중단점에서 숨기기
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    /// 이 중단점에서만 더할 CSS 선언
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub css: String,
}

impl Eq for ResponsiveStyle {}

impl ResponsiveStyle {
    pub fn is_empty(&self) -> bool {
        self.frame.is_none() && !self.hidden && self.css.is_empty()
    }
}

/// 프론트엔드 모드에서 정하는 웹 개발용 속성. 모두 비어 있으면 저장하지 않는다.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebProps {
    /// HTML `id` 속성 (예: `hero`). 앵커 링크·스크립트에서 찾을 때 쓴다.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub html_id: String,
    /// 추가 CSS 클래스 (예: `card`, `is-primary`). 문서 스타일시트에서 꾸민다.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub classes: Vec<String>,
    /// 이 요소에만 적용할 CSS 선언 (예: `border-radius: 12px; cursor: pointer;`).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub css: String,
    /// 오토 레이아웃 크기 방식 (프레임 안의 자식, "내용에 맞춤" 프레임). 기본은 고정.
    #[serde(default, skip_serializing_if = "LayoutItem::is_default")]
    pub item: LayoutItem,
    /// 재사용 컴포넌트 연결 (원본·인스턴스·인스턴스 안 부품). 바꾸는 건 SetComponent 만 (components.rs).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub component: Option<ComponentRef>,
    /// 반응형 재정의 (중단점별). 바꾸는 건 SetResponsive·SetResponsiveFrames 만 (responsive.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub responsive: Vec<ResponsiveStyle>,
    /// 마우스를 올리거나 키보드 초점이 왔을 때 더할 CSS 선언 (`:hover`, `:focus-visible`)
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub hover_css: String,
    /// 누르고 있는 동안 더할 CSS 선언 (`:active`)
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub active_css: String,
}

impl WebProps {
    pub fn is_empty(&self) -> bool {
        self.html_id.is_empty()
            && self.classes.is_empty()
            && self.css.is_empty()
            && self.hover_css.is_empty()
            && self.active_css.is_empty()
            && self.item.is_default()
            && self.component.is_none()
            && self.responsive.is_empty()
    }
}

/// 재사용 컴포넌트 (Figma 의 Component / Instance). 원본을 고치면 인스턴스가 따라 바뀐다 (components.rs).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ComponentRef {
    /// 원본 컴포넌트의 맨 위 요소 (프레임이면 그 안의 개체가 부품)
    Main { name: String },
    /// 인스턴스의 맨 위 요소
    Instance {
        main: Id,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        overrides: Vec<Override>,
    },
    /// 인스턴스 안 부품. source 는 원본 쪽 같은 부품
    Part {
        source: Id,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        overrides: Vec<Override>,
    },
}

impl ComponentRef {
    /// 원본 쪽 요소 id (원본이면 None)
    pub fn source(&self) -> Option<&str> {
        match self {
            Self::Main { .. } => None,
            Self::Instance { main, .. } => Some(main),
            Self::Part { source, .. } => Some(source),
        }
    }

    pub fn overrides(&self) -> &[Override] {
        match self {
            Self::Main { .. } => &[],
            Self::Instance { overrides, .. } | Self::Part { overrides, .. } => overrides,
        }
    }

    pub fn overrides_mut(&mut self) -> Option<&mut Vec<Override>> {
        match self {
            Self::Main { .. } => None,
            Self::Instance { overrides, .. } | Self::Part { overrides, .. } => Some(overrides),
        }
    }
}

/// 인스턴스에서 직접 고쳐 원본을 따르지 않는 속성
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Override {
    Style,
    Effects,
    /// 글·도형·프레임 설정 등 내용
    Content,
    /// 클래스·요소 CSS·크기 방식
    Web,
    /// 너비·높이
    Size,
    /// 인스턴스 안에서의 위치·회전 (레이아웃 밖 부품)
    Position,
}

/// 오토 레이아웃에서 요소의 너비·높이 방식 (Figma 의 Fixed / Hug / Fill).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutItem {
    #[serde(default)]
    pub width: SizeMode,
    #[serde(default)]
    pub height: SizeMode,
}

impl LayoutItem {
    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SizeMode {
    /// frame 크기 그대로
    #[default]
    Fixed,
    /// 내용에 맞춤: 오토 레이아웃 프레임이 자식 크기에 맞춰 줄고 는다 (다른 요소는 고정과 같음)
    Hug,
    /// 채우기: 부모 프레임의 남은 공간을 채운다
    Fill,
}

/// 프레임 (프론트엔드 모드 컨테이너, HTML `div`). 오토 레이아웃이 켜져 있으면 자식을 늘어놓는다 (layout.rs).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameContent {
    #[serde(default)]
    pub layout: AutoLayout,
    /// 자식 요소 id (같은 슬라이드, 늘어놓는 순서)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Id>,
    /// 프레임 밖으로 나간 내용 자르기 (`overflow:hidden`)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub clip: bool,
}

/// 오토 레이아웃 설정 (CSS flex·grid).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoLayout {
    #[serde(default)]
    pub mode: LayoutMode,
    /// 자식 사이 간격 (flex `gap`, grid 열 간격)
    #[serde(default)]
    pub gap: f32,
    /// 줄 사이 간격 (줄바꿈한 flex 의 줄, grid 의 행)
    #[serde(default)]
    pub cross_gap: f32,
    /// 안쪽 여백 [위, 오른쪽, 아래, 왼쪽]
    #[serde(default)]
    pub padding: [f32; 4],
    /// 주축 정렬 (grid 는 칸 안 가로 정렬)
    #[serde(default)]
    pub justify: LayoutJustify,
    /// 교차축 정렬 (grid 는 칸 안 세로 정렬)
    #[serde(default)]
    pub align: LayoutAlign,
    /// flex 줄바꿈
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub wrap: bool,
    /// grid 열 수
    #[serde(default = "default_columns")]
    pub columns: u32,
    /// 간격 토큰 연결 (값은 토큰에서 가져오고, 내보낼 때 `var(--이름)`)
    #[serde(default, skip_serializing_if = "LayoutTokens::is_empty")]
    pub tokens: LayoutTokens,
}

/// 오토 레이아웃 값에 연결한 간격 토큰 이름 (비면 연결 없음)
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutTokens {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub gap: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub cross_gap: String,
    /// 네 방향 안쪽 여백 모두
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub padding: String,
}

impl LayoutTokens {
    pub fn is_empty(&self) -> bool {
        self.gap.is_empty() && self.cross_gap.is_empty() && self.padding.is_empty()
    }
}

/// 디자인 토큰: 이름(CSS 변수 이름, `--` 없이)과 값
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesignToken {
    pub name: String,
    pub kind: TokenKind,
    /// 색: CSS 색 (#2563eb), 글꼴: 글꼴 이름, 간격: px 숫자
    pub value: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TokenKind {
    Color,
    Font,
    Spacing,
}

fn default_columns() -> u32 {
    2
}

impl Default for AutoLayout {
    fn default() -> Self {
        Self {
            mode: LayoutMode::None,
            gap: 0.0,
            cross_gap: 0.0,
            padding: [0.0; 4],
            justify: LayoutJustify::Start,
            align: LayoutAlign::Start,
            wrap: false,
            columns: default_columns(),
            tokens: LayoutTokens::default(),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LayoutMode {
    /// 오토 레이아웃 없음: 자식은 제자리 (절대 위치)
    #[default]
    None,
    /// 가로로 늘어놓기 (`flex-direction:row`)
    Row,
    /// 세로로 늘어놓기 (`flex-direction:column`)
    Column,
    /// 격자 (`display:grid`, 같은 너비의 열)
    Grid,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LayoutJustify {
    #[default]
    Start,
    Center,
    End,
    SpaceBetween,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LayoutAlign {
    #[default]
    Start,
    Center,
    End,
}

/// 문서 스타일시트 최대 길이 (바이트).
pub const STYLESHEET_MAX: usize = 200_000;
/// 사용자 스크립트 최대 길이
pub const SCRIPT_MAX: usize = 200_000;
/// 요소 CSS 최대 길이 (바이트).
pub const ELEMENT_CSS_MAX: usize = 20_000;

/// HTML id·클래스 이름으로 쓸 수 있는지: 영문자로 시작하고 영문·숫자·`-`·`_` 만.
pub fn is_web_name(s: &str) -> bool {
    let mut chars = s.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && s.len() <= 64
}

/// 웹 속성 검사·정리: 앞뒤 공백 제거, 빈·중복 클래스 제거.
pub fn validate_web_props(mut web: WebProps) -> crate::Result<WebProps> {
    use crate::Error;
    web.html_id = web.html_id.trim().to_string();
    if !web.html_id.is_empty() && !is_web_name(&web.html_id) {
        return Err(Error::Invalid(format!(
            "HTML id 는 영문자로 시작하고 영문·숫자·-·_ 만 쓸 수 있어요: {}",
            web.html_id
        )));
    }
    let mut classes: Vec<String> = Vec::new();
    for c in web.classes.iter().flat_map(|c| c.split_whitespace()) {
        if !is_web_name(c) {
            return Err(Error::Invalid(format!(
                "클래스 이름은 영문자로 시작하고 영문·숫자·-·_ 만 쓸 수 있어요: {c}"
            )));
        }
        if c.starts_with("sf-") {
            return Err(Error::Invalid(format!("sf- 로 시작하는 클래스는 SlideFlow 가 씁니다: {c}")));
        }
        if !classes.iter().any(|x| x == c) {
            classes.push(c.to_string());
        }
    }
    if classes.len() > 32 {
        return Err(Error::Invalid("클래스는 32개까지 붙일 수 있어요".into()));
    }
    web.classes = classes;
    if web.css.len() > ELEMENT_CSS_MAX {
        return Err(Error::Invalid("요소 CSS 가 너무 깁니다".into()));
    }
    web.css = web.css.trim().to_string();
    for (label, css) in [("마우스 올림", &mut web.hover_css), ("누름", &mut web.active_css)] {
        if css.len() > ELEMENT_CSS_MAX {
            return Err(Error::Invalid(format!("{label} 상태 CSS 가 너무 깁니다")));
        }
        *css = css.trim().to_string();
    }
    Ok(web)
}

/// 상대 위치 기준. 화면비가 슬라이드와 다를 때 늘어난 여백을 어느 쪽에 둘지 정한다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Anchor {
    #[serde(default)]
    pub x: AnchorX,
    #[serde(default)]
    pub y: AnchorY,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnchorX {
    /// 왼쪽 가장자리에서 같은 거리
    Left,
    /// 가운데 기준 (절대 위치와 같음)
    #[default]
    Center,
    /// 오른쪽 가장자리에서 같은 거리
    Right,
    /// 왼쪽은 그대로, 너비를 늘려 오른쪽도 가장자리에서 같은 거리
    Stretch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnchorY {
    Top,
    #[default]
    Middle,
    Bottom,
    Stretch,
}

impl AnchorX {
    pub fn as_str(self) -> &'static str {
        match self {
            AnchorX::Left => "left",
            AnchorX::Center => "center",
            AnchorX::Right => "right",
            AnchorX::Stretch => "stretch",
        }
    }
}

impl AnchorY {
    pub fn as_str(self) -> &'static str {
        match self {
            AnchorY::Top => "top",
            AnchorY::Middle => "middle",
            AnchorY::Bottom => "bottom",
            AnchorY::Stretch => "stretch",
        }
    }
}
