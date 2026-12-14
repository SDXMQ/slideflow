//! 슬라이드 전환·애니메이션·상시 효과·인터랙션 모델.

use serde::{Deserialize, Serialize};

use super::{Color, Id, default_true, half, is_web_name, one};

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

/// 미디어 책갈피에 도달했을 때 애니메이션을 재생하도록 연결.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkTrigger {
    pub media_id: Id,
    pub bookmark_id: Id,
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
    /// 미디어 책갈피 도달 시 자동 실행 트리거 (있으면 일반 클릭 순서에서 빠진다).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bookmark_trigger: Option<BookmarkTrigger>,
    /// 애니메이션 시작 시 함께 재생할 소리.
    #[serde(default, skip_serializing_if = "is_sound_none")]
    pub sound: TransitionSound,
    /// 단락별/순서 재생을 마지막 항목부터 역순으로 실행.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reverse_order: bool,
    /// 반복·되감기·애니메이션 후·트리거 등 고급 옵션 (모두 생략 가능).
    #[serde(flatten)]
    pub more: AnimOptions,
}

fn is_sound_none(s: &TransitionSound) -> bool {
    *s == TransitionSound::None
}

impl Animation {
    pub fn is_valid(&self) -> bool {
        self.duration_ms <= 600_000 && self.delay_ms <= 600_000 && self.to.is_none_or(|t| t.is_valid()) && self.more.is_valid()
    }
}

/// 애니메이션 고급 옵션 (효과 옵션·타이밍 설정).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimOptions {
    /// 반복 횟수 (2 이상). 없으면 1번.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat: Option<u32>,
    /// 반복: 다음 클릭할 때까지 / 슬라이드 끝까지 (있으면 `repeat` 보다 우선).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat_until: Option<RepeatUntil>,
    /// 재생 후 되감기: 끝나면 처음 상태로 돌아간다 (등장이면 다시 숨는다).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub rewind: bool,
    /// 애니메이션 후: 숨기기 / 다음 클릭 시 숨기기 / 색 흐리게.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<AfterAnim>,
    /// `after = Dim` 일 때 바꿀 글자·채우기 색 (없으면 회색).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dim_color: Option<Color>,
    /// 트리거: 이 요소(같은 슬라이드)를 누르면 재생. 있으면 클릭 순서에서 빠져 따로 재생된다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trigger_el: Option<Id>,
    /// 글자·단어 단위일 때 다음 글자까지 간격 (재생 시간 대비 비율, 0..1). 없으면 0.1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stagger: Option<f32>,
}

impl AnimOptions {
    pub fn is_valid(&self) -> bool {
        self.repeat.is_none_or(|n| (2..=100).contains(&n))
            && self.stagger.is_none_or(|v| v.is_finite() && (0.0..=1.0).contains(&v))
            && self.trigger_el.as_ref().is_none_or(|id| id.len() <= 128)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RepeatUntil {
    NextClick,
    EndOfSlide,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AfterAnim {
    /// 애니메이션 후 숨기기
    Hide,
    /// 다음 클릭 시 숨기기
    HideOnClick,
    /// 색 흐리게 (`dim_color`)
    Dim,
}

/// 텍스트 애니메이션 시퀀스 (효과 옵션 › 시퀀스).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnimSequence {
    /// 하나의 개체로
    #[default]
    AsOne,
    /// 단락별로: 클릭이면 단락마다 클릭 한 번, 아니면 단락이 차례로 이어서
    ByParagraph,
    /// 텍스트 애니메이션: 단어 단위로 (한 번의 재생 안에서 차례로)
    ByWord,
    /// 텍스트 애니메이션: 글자 단위로
    ByLetter,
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
    /// 선 색 바꾸기 (`Animation::color`). 유지.
    LineColor,
    /// 개체 색 바꾸기 (`Animation::color`). 유지.
    ObjectColor,
    /// 보색으로 바꾸기. 유지.
    ComplementaryColor,
    /// 세필하기 (`Animation::color`). 유지.
    BrushColor,
    /// 굵게 나타내기. 유지.
    BoldReveal,
    /// 지정한 상태로 옮겨 가기 (`Animation::to`). 끝 상태를 유지한다.
    MoveTo,
    // ── 추가 나타내기 ──
    Appear,
    WipeInLeft,
    WipeInRight,
    WipeInUp,
    WipeInDown,
    SplitIn,
    WheelIn,
    GrowTurnIn,
    SwivelIn,
    BounceIn,
    FloatIn,
    RiseUp,
    // ── 추가 끝내기 ──
    Disappear,
    WipeOutLeft,
    WipeOutRight,
    WipeOutUp,
    WipeOutDown,
    SplitOut,
    WheelOut,
    ShrinkTurnOut,
    SwivelOut,
    BounceOut,
    FloatOut,
    SinkDown,
    // ── 추가 강조 ──
    Teeter,
    ColorPulse,
    BoldFlash,
    Darken,
    Lighten,
    Desaturate,
    /// 크게/작게: `amount` 배율 (없으면 1.5). 유지.
    GrowShrink,
}

impl AnimPreset {
    pub fn is_exit(self) -> bool {
        use AnimPreset::*;
        matches!(
            self,
            FadeOut
                | SlideOutLeft
                | SlideOutRight
                | SlideOutUp
                | SlideOutDown
                | ZoomOut
                | BlurOut
                | Disappear
                | WipeOutLeft
                | WipeOutRight
                | WipeOutUp
                | WipeOutDown
                | SplitOut
                | WheelOut
                | ShrinkTurnOut
                | SwivelOut
                | BounceOut
                | FloatOut
                | SinkDown
        )
    }

    pub fn is_emphasis(self) -> bool {
        use AnimPreset::*;
        matches!(
            self,
            Pulse
                | Shake
                | Glow
                | Spin
                | Grow
                | FillColor
                | FontColor
                | Transparency
                | Underline
                | Wave
                | Teeter
                | ColorPulse
                | BoldFlash
                | Darken
                | Lighten
                | Desaturate
                | GrowShrink
                | LineColor
                | ObjectColor
                | ComplementaryColor
                | BrushColor
                | BoldReveal
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnimTrigger {
    OnClick,
    WithPrevious,
    AfterPrevious,
}
