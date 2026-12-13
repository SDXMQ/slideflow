//! SlideFlow 문서 모델 (`document.json`).
//!
//! - 좌표는 스테이지 픽셀(기본 1920x1080) 기준 절대좌표.
//! - 직렬화: JSON, 필드는 camelCase, 열거형은 `"type"` 태그.
//! - z-order = `Slide::elements` 배열 순서 (뒤쪽이 위).

use serde::{Deserialize, Serialize};

pub use crate::objects::*;

/// 현재 문서 스키마 버전. 바뀌면 `migrate` 에 변환 단계를 추가한다.
pub const SCHEMA_VERSION: u32 = 2;

pub type Id = String;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Presentation {
    pub meta: Meta,
    #[serde(default)]
    pub theme: Theme,
    #[serde(default)]
    pub assets: Vec<Asset>,
    pub slides: Vec<Slide>,
    /// 모든 슬라이드의 기본 머리글/바닥글 (슬라이드별 `Slide::footer` 가 우선).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub footer: Option<Footer>,
    /// 슬라이드 쇼 설정 (쇼 설정 대화상자).
    #[serde(default)]
    pub show: ShowSettings,
    /// 문서가 쓰는 글꼴 목록 (웹 글꼴·가져온 글꼴 파일·PC 글꼴). 테마 글꼴은 테마에 있다.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fonts: Vec<DocFont>,
    /// 슬라이드 마스터(맨 앞)와 레이아웃들. 모양이 슬라이드와 같아 편집 명령이 그대로 통한다.
    /// 비어 있으면 마스터 없이 테마만 쓴다 (예전 문서).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layouts: Vec<Slide>,
    /// 프론트엔드 모드: 문서 스타일시트 (CSS). 편집 화면과 내보낸 웹 모두에 적용된다.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub stylesheet: String,
    /// 구역 (슬라이드 묶음). 비어 있으면 구역 없음.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sections: Vec<Section>,
    /// 프론트엔드 모드: 디자인 토큰 (색·글꼴·간격 변수). 요소는 `var(--이름)` 으로 쓴다 (tokens.rs)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tokens: Vec<DesignToken>,
    /// 프론트엔드 모드: 반응형 중단점 (태블릿·모바일). 비어 있으면 데스크톱만 (responsive.rs)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub breakpoints: Vec<Breakpoint>,
    /// 프론트엔드 모드: 사용자 스크립트 (JS). 편집 화면에서는 실행하지 않고, 내보낸 웹의 js/app.js 로 나간다.
    /// 인터랙션의 `Script { name }` 동작은 여기서 `SlideFlow.on(name, fn)` 으로 등록한 함수를 부른다.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub script: String,
}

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

/// 구역: `first` 슬라이드부터 다음 구역이 시작하기 전까지를 한 묶음으로 본다.
/// 시작 슬라이드가 없어진 구역은 보이지 않고 (앞 구역에 합쳐 보임), 슬라이드를 되살리면 다시 나타난다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    pub id: Id,
    pub name: String,
    /// 구역이 시작하는 슬라이드 id
    pub first: Id,
}

/// 구역 이름 최대 길이 (글자 수)
pub const SECTION_NAME_MAX: usize = 200;

/// 문서 글꼴 하나.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocFont {
    /// CSS font-family 이름
    pub family: String,
    pub source: FontSource,
    /// `Web`: 글꼴 CSS URL (https)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub css_url: Option<String>,
    /// `File`: 가져온 글꼴 파일 (굵기·기울임별)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<FontFile>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fallback: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FontSource {
    /// 무료 웹 글꼴 (CDN)
    Web,
    /// 가져온 TTF/OTF (문서 에셋). 내보낼 때 쓰인 글자만 WOFF2 로 넣는다.
    File,
    /// 이 PC 에 설치된 글꼴. 내보낼 때 찾을 수 있으면 쓰인 글자만 넣는다.
    System,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FontFile {
    pub asset_id: Id,
    #[serde(default = "normal_weight")]
    pub weight: u16,
    #[serde(default)]
    pub italic: bool,
}

fn normal_weight() -> u16 {
    400
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub title: String,
    pub schema_version: u32,
    /// 이 문서를 읽을 수 있는 최소 스키마 버전. 없으면 `schema_version` 과 같게 본다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_reader_version: Option<u32>,
    pub size: Size,
    /// 내부 id 생성용 카운터. `Presentation::next_id` 로만 증가시킨다.
    #[serde(default)]
    pub id_counter: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

impl Default for Size {
    fn default() -> Self {
        Self { width: 1920, height: 1080 }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    pub colors: Vec<Color>,
    pub fonts: ThemeFonts,
    pub background: Background,
    /// 테마 갤러리 이름 (표시용, 없으면 사용자 지정).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
}

impl Default for Theme {
    fn default() -> Self {
        Self {
            colors: vec!["#111827".into(), "#2563eb".into(), "#f59e0b".into(), "#ffffff".into()],
            fonts: ThemeFonts::default(),
            background: Background::Solid { color: "#ffffff".into() },
            name: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeFonts {
    pub heading: FontRef,
    pub body: FontRef,
}

impl Default for ThemeFonts {
    fn default() -> Self {
        Self {
            heading: FontRef::pretendard(),
            body: FontRef::pretendard(),
        }
    }
}

/// 폰트 참조. MVP 정책: CDN 링크 + 시스템 폴백 (DESIGN §6).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FontRef {
    pub family: String,
    /// 웹폰트 CSS URL (없으면 시스템 폰트로 간주).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub css_url: Option<String>,
    /// 폴백 체인, 예: `["Malgun Gothic", "sans-serif"]`.
    #[serde(default)]
    pub fallback: Vec<String>,
}

impl FontRef {
    pub fn pretendard() -> Self {
        Self {
            family: "Pretendard".into(),
            css_url: Some(
                "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
                    .into(),
            ),
            fallback: vec!["Malgun Gothic".into(), "Apple SD Gothic Neo".into(), "sans-serif".into()],
        }
    }
}

/// CSS 색 문자열 (`#rrggbb`, `#rrggbbaa`, `rgb(...)` 등). 내보낼 때 검증·이스케이프한다.
pub type Color = String;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: Id,
    pub kind: AssetKind,
    /// `.sflow` ZIP 내부 경로 (예: `assets/img-1.png`).
    pub path: String,
    pub mime: String,
    #[serde(default)]
    pub hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssetKind {
    Image,
    Font,
    Video,
    Audio,
    /// 3D 모델 (glb·obj·stl)
    Model,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Slide {
    pub id: Id,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<Background>,
    #[serde(default)]
    pub transition: Transition,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub elements: Vec<Element>,
    /// 슬라이드 숨기기: 쇼·내보낸 HTML 탐색에서 건너뛴다.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    /// 이 슬라이드만의 머리글/바닥글. None 이면 `Presentation::footer` 를 따른다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub footer: Option<Footer>,
    /// 슬라이드 메모. 화면에 그리지 않고 내보낸 HTML 소스에 주석으로만 남긴다.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub memos: Vec<Memo>,
    /// 상시(앰비언트) 배경 효과. 에디터에는 정지 화면, 내보낸 HTML 에서만 움직인다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ambient: Option<AmbientEffect>,
    /// 요소 그룹 (요소 id 목록들). 그룹은 함께 선택·이동·크기 조절된다. 렌더링에는 영향 없음.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<Vec<Id>>,
    /// 이 슬라이드가 따르는 레이아웃 (`Presentation::layouts` 의 id).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout: Option<Id>,
    /// 배경 그래픽 숨기기: 마스터(와 레이아웃)의 개체를 그리지 않는다.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hide_master: bool,
    /// 레이아웃 이름 (레이아웃·마스터에서만 쓴다)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

/// 슬라이드 메모 (검토용 코멘트).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Memo {
    pub id: Id,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    /// ISO 8601 문자열 (프런트가 채움).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
}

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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transition {
    pub kind: TransitionKind,
    pub duration_ms: u32,
    #[serde(default)]
    pub easing: Easing,
    /// 효과 옵션: 새 슬라이드가 들어오는 방향 (slide/wipe/cover/reveal/flip).
    #[serde(default)]
    pub direction: TransitionDirection,
    #[serde(default)]
    pub sound: TransitionSound,
    /// 화면 전환 시기: 마우스를 클릭할 때.
    #[serde(default = "default_true")]
    pub advance_on_click: bool,
    /// 화면 전환 시기: 다음 시간 후 (ms). 슬라이드 진입 후 이 시간마다 다음 단계로 넘어간다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub advance_after_ms: Option<u32>,
}

fn default_true() -> bool {
    true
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

fn is_true(b: &bool) -> bool {
    *b
}

impl Default for Transition {
    fn default() -> Self {
        Self {
            kind: TransitionKind::None,
            duration_ms: 500,
            easing: Easing::default(),
            direction: TransitionDirection::default(),
            sound: TransitionSound::default(),
            advance_on_click: true,
            advance_after_ms: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TransitionKind {
    None,
    Fade,
    Slide,
    Zoom,
    Wipe,
    Cover,
    Reveal,
    Flip,
    Blur,
    /// 같은 `MorphKey` 를 가진 요소가 이전 슬라이드 위치에서 새 위치로 이동 (FLIP).
    Morph,
    /// CSS 3D 정육면체 회전.
    Cube,
    /// CSS 3D 카드 뒤집기 (런타임 기본 전환 `flip` 과 구분해 `flip3d`).
    Flip3d,
    /// CSS 3D 기울며 밀려남.
    Tilt,
    /// 나누기: 가운데에서 바깥으로 갈라지며 새 슬라이드가 드러남 (방향: 좌우 → 세로로 갈라짐).
    Split,
    /// 깜박이기: 흰 빛이 번쩍이며 바뀜.
    Flash,
    /// 실선 무늬: 가는 막대가 무작위로 채워짐 (방향: 좌우 → 세로 막대).
    RandomBars,
    /// 도형: 가운데에서 원이 커지며 드러남.
    Shape,
    /// 문: 이전 슬라이드가 양쪽 문처럼 열림.
    Doors,
    /// 갤러리: 액자를 넘기듯 비스듬히 밀려남.
    Gallery,
    // 동적 콘텐츠: 배경은 그대로 두고 내용(요소)만 움직인다.
    /// 이동
    Pan,
    /// 관람차
    Ferris,
    /// 컨베이어
    Conveyor,
    /// 회전
    Rotate,
    /// 창문
    Window,
    /// 궤도
    Orbit,
    /// 날기
    FlyThrough,
}

impl TransitionKind {
    /// 배경은 두고 요소만 움직이는 동적 콘텐츠 전환
    pub fn is_dynamic(self) -> bool {
        use TransitionKind::*;
        matches!(self, Pan | Ferris | Conveyor | Rotate | Window | Orbit | FlyThrough)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TransitionDirection {
    #[default]
    FromRight,
    FromLeft,
    FromBottom,
    FromTop,
}

/// 전환 소리. 런타임이 WebAudio 로 합성한다 (음원 파일 없음).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TransitionSound {
    #[default]
    None,
    Chime,
    Click,
    Whoosh,
    Pop,
    Bell,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Easing {
    Linear,
    Ease,
    EaseIn,
    #[default]
    EaseOut,
    EaseInOut,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Element {
    pub id: Id,
    pub frame: Frame,
    #[serde(default)]
    pub style: Style,
    #[serde(default)]
    pub effects: Vec<Effect>,
    #[serde(default)]
    pub animations: Vec<Animation>,
    pub content: Content,
    /// 클릭·마우스 올리기로 실행하는 동작 (슬라이드 쇼·내보낸 HTML)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub interactions: Vec<Interaction>,
    /// 처음에는 숨겨 두고 인터랙션으로 보여 준다 (편집 화면에는 보인다)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub start_hidden: bool,
    /// 화면 채우기(`StageFit::Fill`)로 볼 때 화면 가장자리에 붙일 기준.
    /// None 이면 절대 위치: 슬라이드 크기의 가운데 영역 안에서 그대로 놓인다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<Anchor>,
    /// 개체 틀: 레이아웃의 같은 종류·번호 개체 틀과 이어진다 (위치·서식을 따라감).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<Placeholder>,
    /// 가로세로 비율 고정: 크기를 바꿀 때 비율을 지킨다 (편집 화면 동작만 바꾼다).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub lock_aspect: bool,
    /// 개체 잠금: 편집 화면에서 끌어 옮기기·크기 조절·회전을 막는다 (내보낸 결과는 같다).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// 프론트엔드 모드: HTML id·클래스·요소 CSS. 내보낸 웹에 그대로 쓰인다.
    #[serde(default, skip_serializing_if = "WebProps::is_empty")]
    pub web: WebProps,
}

/// 개체 틀 표시.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Placeholder {
    pub kind: PlaceholderKind,
    /// 같은 종류가 여럿일 때 순서 (콘텐츠 2개 등)
    #[serde(default)]
    pub index: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaceholderKind {
    Title,
    Subtitle,
    Body,
    Picture,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum InteractionTrigger {
    #[default]
    Click,
    /// 마우스를 올리거나 키보드 초점이 오면 실행, 떠나면 되돌린다 (보이기·숨기기·바꾸기)
    Hover,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Interaction {
    #[serde(default)]
    pub trigger: InteractionTrigger,
    pub action: InteractionAction,
}

/// 인터랙션 동작. 대상은 같은 슬라이드의 요소 id.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum InteractionAction {
    Show {
        targets: Vec<Id>,
    },
    Hide {
        targets: Vec<Id>,
    },
    Toggle {
        targets: Vec<Id>,
    },
    /// 대상에 애니메이션 효과 하나 재생 (등장이면 보이고, 퇴장이면 끝나고 숨긴다)
    Play {
        target: Id,
        preset: AnimPreset,
    },
    GoToSlide {
        slide_id: Id,
    },
    NextSlide,
    PrevSlide,
    /// http(s)·mailto 만 연다
    OpenLink {
        url: String,
    },
    /// 사용자 스크립트(`Presentation::script`)에서 `SlideFlow.on(name, fn)` 으로 등록한 함수 실행.
    /// 편집 화면·앱 슬라이드 쇼에서는 아무 일도 하지 않고, 내보낸 웹에서만 동작한다.
    Script {
        name: String,
    },
}

impl InteractionAction {
    /// 이 동작이 가리키는 요소 id 들 (슬라이드 이동 대상은 제외).
    pub fn targets_mut(&mut self) -> Vec<&mut Id> {
        match self {
            Self::Show { targets } | Self::Hide { targets } | Self::Toggle { targets } => targets.iter_mut().collect(),
            Self::Play { target, .. } => vec![target],
            _ => vec![],
        }
    }

    pub fn is_valid(&self) -> bool {
        match self {
            Self::Show { targets } | Self::Hide { targets } | Self::Toggle { targets } => targets.len() <= 200,
            Self::OpenLink { url } => url.len() <= 2000 && safe_link(url),
            Self::Script { name } => name.len() <= 64 && is_web_name(name),
            _ => true,
        }
    }
}

/// 열어도 되는 링크 (스크립트 URL 막기)
pub fn safe_link(url: &str) -> bool {
    let u = url.trim().to_ascii_lowercase();
    u.starts_with("https://") || u.starts_with("http://") || u.starts_with("mailto:")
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

/// 상시 배경 효과 (runtime/effects).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AmbientEffect {
    pub kind: AmbientKind,
    /// 비어 있으면 종류별 기본 색.
    #[serde(default)]
    pub colors: Vec<Color>,
    /// 배속 (1 = 기본).
    #[serde(default = "one")]
    pub speed: f32,
    /// 0..1 입자 수·세기 (런타임이 상한을 둔다).
    #[serde(default = "half")]
    pub density: f32,
    /// 필름 노이즈(그레인) 덧씌움.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub grain: bool,
    /// 마우스 시차(패럴랙스).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub parallax: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AmbientKind {
    /// 흐르는 그라디언트
    Gradient,
    /// 오로라
    Aurora,
    /// 메시 그라디언트 표류
    Mesh,
    Dots,
    Snow,
    Bokeh,
    Stars,
    /// 슬라이드 진입 시 색종이 터짐
    Confetti,
    /// 노이즈만
    Grain,
    /// 3D 떠다니는 기하 도형 (와이어프레임)
    Shapes3d,
    /// 3D 입자 필드
    Particles3d,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum MotionKind {
    Float,
    Pulse,
    Glow,
    Spin,
    Sway,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TextEffectKind {
    SplitLetters,
    SplitWords,
    Typewriter,
    Scramble,
    CountUp,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MotionKeyframe {
    /// 0..1 시간 위치
    pub offset: f32,
    #[serde(default)]
    pub x: f32,
    #[serde(default)]
    pub y: f32,
    #[serde(default = "one")]
    pub scale: f32,
    /// 도
    #[serde(default)]
    pub rotate: f32,
    #[serde(default = "one")]
    pub opacity: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Animation {
    pub preset: AnimPreset,
    pub trigger: AnimTrigger,
    #[serde(default)]
    pub delay_ms: u32,
    pub duration_ms: u32,
    #[serde(default)]
    pub easing: Easing,
    /// 슬라이드 안 재생 순서 키 (요소를 가로지름). 정렬: (order, 요소 z 순서, 요소 안 인덱스).
    /// 기본 0 이면 기존 문서처럼 요소 순서를 따른다. 애니메이션 창이 0..n 으로 다시 매긴다.
    #[serde(default)]
    pub order: u32,
    /// `MoveTo`: 옮겨 갈 상태 (원래 자리 기준). 녹화·전후 상태로 만든다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<MoveTarget>,
    /// 색 강조(`FillColor`·`FontColor`)의 바꿀 색. 없으면 런타임 기본(빨강).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Color>,
    /// `Transparency`: 투명도 0..1 (없으면 0.5).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub amount: Option<f32>,
    /// 효과 옵션 › 시퀀스: 텍스트를 단락별로 하나씩.
    #[serde(default, skip_serializing_if = "AnimSequence::is_as_one")]
    pub sequence: AnimSequence,
}

/// 텍스트 애니메이션 시퀀스 (PowerPoint 효과 옵션 › 시퀀스).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnimSequence {
    /// 하나의 개체로
    #[default]
    AsOne,
    /// 단락별로: 클릭이면 단락마다 클릭 한 번, 아니면 단락이 차례로 이어서
    ByParagraph,
}

impl AnimSequence {
    pub fn is_as_one(&self) -> bool {
        *self == AnimSequence::AsOne
    }
}

/// 움직임의 도착 상태. 원래 자리·크기·각도 기준이라, 앞의 움직임이 끝난 곳에서 여기로 간다.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveTarget {
    /// 이동량 (px)
    #[serde(default)]
    pub x: f32,
    #[serde(default)]
    pub y: f32,
    /// 가로·세로 배율
    #[serde(default = "one")]
    pub scale_x: f32,
    #[serde(default = "one")]
    pub scale_y: f32,
    /// 더 돌릴 각도 (도)
    #[serde(default)]
    pub rotate: f32,
    #[serde(default = "one")]
    pub opacity: f32,
}

impl MoveTarget {
    pub fn is_valid(&self) -> bool {
        let v = [self.x, self.y, self.scale_x, self.scale_y, self.rotate, self.opacity];
        v.iter().all(|x| x.is_finite())
            && self.x.abs() <= 100_000.0
            && self.y.abs() <= 100_000.0
            && (0.0..=100.0).contains(&self.scale_x)
            && (0.0..=100.0).contains(&self.scale_y)
            && (0.0..=1.0).contains(&self.opacity)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnimPreset {
    FadeIn,
    SlideInLeft,
    SlideInRight,
    SlideInUp,
    SlideInDown,
    ZoomIn,
    BlurIn,
    Typewriter,
    // 퇴장
    FadeOut,
    SlideOutLeft,
    SlideOutRight,
    SlideOutUp,
    SlideOutDown,
    ZoomOut,
    BlurOut,
    // 강조
    Pulse,
    Shake,
    Glow,
    Spin,
    Grow,
    /// 채우기 색 바꾸기 (`Animation::color`). 슬라이드가 끝날 때까지 유지.
    FillColor,
    /// 글꼴 색 바꾸기 (`Animation::color`). 유지.
    FontColor,
    /// 투명하게 (`Animation::amount`). 유지.
    Transparency,
    /// 밑줄 긋기 (텍스트). 유지.
    Underline,
    /// 물결
    Wave,
    /// 지정한 상태로 옮겨 가기 (`Animation::to`). 끝 상태를 유지한다.
    MoveTo,
}

impl AnimPreset {
    pub fn is_exit(self) -> bool {
        use AnimPreset::*;
        matches!(
            self,
            FadeOut | SlideOutLeft | SlideOutRight | SlideOutUp | SlideOutDown | ZoomOut | BlurOut
        )
    }

    pub fn is_emphasis(self) -> bool {
        use AnimPreset::*;
        matches!(
            self,
            Pulse | Shake | Glow | Spin | Grow | FillColor | FontColor | Transparency | Underline | Wave
        )
    }
}

/// 슬라이드 쇼 설정.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowSettings {
    /// 마지막 슬라이드 다음에 처음으로 돌아가 Esc 를 누를 때까지 반복.
    #[serde(default)]
    pub loop_until_esc: bool,
    /// 화면비가 슬라이드와 다른 화면에서 보는 방식.
    #[serde(default, skip_serializing_if = "StageFit::is_letterbox")]
    pub fit: StageFit,
    /// 발표 중 도구(레이저·펜·검은 화면·모든 슬라이드 보기)를 쇼와 내보낸 HTML 에 넣는다.
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    pub tools: bool,
    /// 펜 기본 색. 없으면 빨강.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pen_color: Option<Color>,
    /// 레이저 포인터 색. 없으면 빨강.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub laser_color: Option<Color>,
}

impl Default for ShowSettings {
    fn default() -> Self {
        Self {
            loop_until_esc: false,
            fit: StageFit::default(),
            tools: true,
            pen_color: None,
            laser_color: None,
        }
    }
}

/// 화면비가 다른 화면에 슬라이드를 맞추는 방식.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StageFit {
    /// 슬라이드 비율 그대로, 남는 곳은 검은 여백 (기본)
    #[default]
    Letterbox,
    /// 배경을 화면 끝까지 넓히고, 요소는 위치 기준(`Element::anchor`)에 따라 가장자리로 옮긴다
    Fill,
}

impl StageFit {
    pub fn is_letterbox(&self) -> bool {
        *self == StageFit::Letterbox
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnimTrigger {
    OnClick,
    WithPrevious,
    AfterPrevious,
}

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
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaOptions {
    /// 슬라이드가 나타나면 자동 재생 (발표 런타임).
    #[serde(default)]
    pub autoplay: bool,
    #[serde(default, rename = "loop")]
    pub looping: bool,
}

/// 머리글/바닥글 (날짜, 바닥글 텍스트, 슬라이드 번호).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Footer {
    #[serde(default)]
    pub show_date: bool,
    /// 표시할 날짜 문자열. `auto_date` 면 발표 런타임이 현재 날짜로 바꾼다.
    #[serde(default)]
    pub date_text: String,
    #[serde(default)]
    pub auto_date: bool,
    #[serde(default)]
    pub show_slide_number: bool,
    #[serde(default)]
    pub show_footer: bool,
    #[serde(default)]
    pub footer_text: String,
    /// 첫(제목) 슬라이드에는 표시하지 않음.
    #[serde(default)]
    pub hide_on_first: bool,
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

fn one() -> f32 {
    1.0
}

fn half() -> f32 {
    0.5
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

impl Presentation {
    /// 빈 슬라이드 1장짜리 새 문서.
    pub fn new(title: impl Into<String>) -> Self {
        let mut p = Self {
            stylesheet: String::new(),
            sections: Vec::new(),
            tokens: vec![],
            breakpoints: vec![],
            script: String::new(),
            meta: Meta {
                title: title.into(),
                schema_version: SCHEMA_VERSION,
                min_reader_version: None,
                size: Size::default(),
                id_counter: 0,
            },
            theme: Theme::default(),
            assets: vec![],
            slides: vec![],
            footer: None,
            show: ShowSettings::default(),
            fonts: vec![],
            layouts: vec![],
        };
        let id = p.next_id("s");
        p.slides.push(Slide::new(id));
        p
    }

    /// 문서 안에서 유일한 id 생성 (`s1`, `e2` ...).
    pub fn next_id(&mut self, prefix: &str) -> Id {
        self.meta.id_counter += 1;
        format!("{prefix}{}", self.meta.id_counter)
    }

    /// 슬라이드 또는 레이아웃(마스터 포함).
    pub fn slide(&self, id: &str) -> Option<&Slide> {
        self.all_slides().find(|s| s.id == id)
    }

    pub fn slide_mut(&mut self, id: &str) -> Option<&mut Slide> {
        self.slides.iter_mut().chain(self.layouts.iter_mut()).find(|s| s.id == id)
    }

    /// 슬라이드 다음에 레이아웃(마스터 포함)까지.
    pub fn all_slides(&self) -> impl Iterator<Item = &Slide> {
        self.slides.iter().chain(self.layouts.iter())
    }

    /// `all_slides` 순서의 i 번째.
    pub fn slide_at(&self, i: usize) -> &Slide {
        if i < self.slides.len() {
            &self.slides[i]
        } else {
            &self.layouts[i - self.slides.len()]
        }
    }

    pub fn slide_at_mut(&mut self, i: usize) -> &mut Slide {
        let n = self.slides.len();
        if i < n { &mut self.slides[i] } else { &mut self.layouts[i - n] }
    }

    /// 슬라이드 마스터 (레이아웃 목록 맨 앞)
    pub fn master(&self) -> Option<&Slide> {
        self.layouts.first()
    }

    /// 레이아웃(마스터 제외)인지
    pub fn is_layout(&self, id: &str) -> bool {
        self.layouts.iter().skip(1).any(|l| l.id == id)
    }

    pub fn is_master(&self, id: &str) -> bool {
        self.master().is_some_and(|m| m.id == id)
    }

    pub fn slide_index(&self, id: &str) -> Option<usize> {
        self.slides.iter().position(|s| s.id == id)
    }

    /// 요소가 속한 (`all_slides` 순서의 슬라이드 인덱스, 요소 인덱스). 레이아웃 요소도 찾는다.
    pub fn locate_element(&self, el_id: &str) -> Option<(usize, usize)> {
        self.all_slides()
            .enumerate()
            .find_map(|(si, s)| s.elements.iter().position(|e| e.id == el_id).map(|ei| (si, ei)))
    }

    pub fn element(&self, el_id: &str) -> Option<&Element> {
        self.locate_element(el_id).map(|(s, e)| &self.slide_at(s).elements[e])
    }

    pub fn element_mut(&mut self, el_id: &str) -> Option<&mut Element> {
        self.locate_element(el_id).map(move |(s, e)| &mut self.slide_at_mut(s).elements[e])
    }

    pub fn asset(&self, id: &str) -> Option<&Asset> {
        self.assets.iter().find(|a| a.id == id)
    }

    /// 이 문서를 온전히 읽고 편집할 수 있는 최소 스키마 버전.
    /// v2 전용 기능(프레임·줌·컴포넌트·토큰·반응형·스크립트·스타일시트·구역)을 쓰면 2, 아니면 1.
    pub fn required_reader_version(&self) -> u32 {
        let uses_v2 = !self.tokens.is_empty()
            || !self.breakpoints.is_empty()
            || !self.script.is_empty()
            || !self.stylesheet.is_empty()
            || !self.sections.is_empty()
            || self
                .all_slides()
                .flat_map(|s| s.elements.iter())
                .any(|el| matches!(el.content, Content::Frame(_) | Content::Zoom(_)) || el.web.component.is_some());
        if uses_v2 { 2 } else { 1 }
    }

    pub fn to_json(&self) -> serde_json::Result<String> {
        serde_json::to_string_pretty(self)
    }

    /// JSON 을 읽고 필요하면 스키마 마이그레이션.
    pub fn from_json(json: &str) -> crate::Result<Self> {
        let value: serde_json::Value = serde_json::from_str(json)?;
        let value = migrate(value)?;
        let mut doc: Self = serde_json::from_value(value)?;
        doc.repair();
        Ok(doc)
    }

    /// 손으로 쓴 JSON·다른 도구·옛 버전에서 온 문서를 렌더러가 믿을 수 있게 고친다.
    /// - id 카운터를 문서 안 가장 큰 번호 이상으로 (새 id 가 기존 id 와 겹치지 않게)
    /// - 차트 계열 값 수를 항목 수에 맞추고, 유한하지 않은 값은 빈 값으로
    pub fn repair(&mut self) {
        let mut max = self.meta.id_counter;
        let mut see = |id: &str| {
            let digits = id.trim_start_matches(|c: char| !c.is_ascii_digit());
            if let Ok(n) = digits.parse::<u64>() {
                max = max.max(n);
            }
        };
        for a in &self.assets {
            see(&a.id);
        }
        for s in self.slides.iter().chain(self.layouts.iter()) {
            see(&s.id);
            s.elements.iter().for_each(|e| see(&e.id));
            s.memos.iter().for_each(|m| see(&m.id));
        }
        self.meta.id_counter = max;

        for el in self.slides.iter_mut().flat_map(|s| s.elements.iter_mut()) {
            if let Content::Chart(c) = &mut el.content {
                let n = c.categories.len();
                for series in &mut c.series {
                    series.values.resize(n, None);
                    for v in &mut series.values {
                        if v.is_some_and(|x| !x.is_finite()) {
                            *v = None;
                        }
                    }
                }
            }
        }
    }
}

impl Slide {
    pub fn new(id: Id) -> Self {
        Self {
            id,
            background: None,
            transition: Transition::default(),
            notes: String::new(),
            elements: vec![],
            memos: vec![],
            footer: None,
            hidden: false,
            ambient: None,
            groups: vec![],
            layout: None,
            hide_master: false,
            name: None,
        }
    }
}

/// 스키마 마이그레이션. `minReaderVersion` 이 현재 지원 버전보다 높으면 거부하고,
/// 이전 버전 문서는 현재 `SCHEMA_VERSION` 까지 단계별로 변환한다.
fn migrate(mut value: serde_json::Value) -> crate::Result<serde_json::Value> {
    let version = value
        .pointer("/meta/schemaVersion")
        .and_then(|v| v.as_u64())
        .ok_or(crate::Error::Invalid("meta.schemaVersion 없음".into()))?;
    if version == 0 {
        return Err(crate::Error::Invalid("알 수 없는 스키마 버전 0".into()));
    }
    let min_reader = value.pointer("/meta/minReaderVersion").and_then(|v| v.as_u64()).unwrap_or(version);
    if min_reader > SCHEMA_VERSION as u64 {
        return Err(crate::Error::UnsupportedVersion(min_reader as u32));
    }
    let mut v = version;
    while v < SCHEMA_VERSION as u64 {
        value = migrate_step(v, value)?;
        v += 1;
    }
    Ok(value)
}

fn migrate_step(from: u64, mut value: serde_json::Value) -> crate::Result<serde_json::Value> {
    match from {
        1 => {
            if let Some(meta) = value.get_mut("meta").and_then(|m| m.as_object_mut()) {
                meta.insert("schemaVersion".into(), serde_json::json!(2));
            }
            Ok(value)
        }
        v => Err(crate::Error::Invalid(format!("알 수 없는 스키마 버전 {v}"))),
    }
}
