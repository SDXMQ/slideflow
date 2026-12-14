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

mod animation;
mod path;
mod style;
mod text;
mod web;

pub use animation::*;
pub use path::*;
pub use style::*;
pub use text::*;
pub use web::*;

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
    /// 문서 언어 코드 (BCP-47, 예: `"ko"`, `"en-US"`). 없으면 `"ko"` 로 간주.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keywords: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// 최종본으로 표시 (편집 잠금 안내 배너).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub finalized: bool,
    /// 읽기 전용 권장.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
    /// 편집 잠금 해제용 비밀번호 SHA-256 해시 (hex).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password_hash: Option<String>,
}

/// BCP-47 형식의 간단한 언어 코드 검사 (`ko`, `en`, `en-US`, `zh-Hans` 등).
pub fn is_valid_lang(tag: &str) -> bool {
    if tag.is_empty() || tag.len() > 32 {
        return false;
    }
    let mut parts = tag.split('-');
    let Some(first) = parts.next() else {
        return false;
    };
    if !(2..=3).contains(&first.len()) || !first.bytes().all(|b| b.is_ascii_alphabetic()) {
        return false;
    }
    parts.all(|p| (2..=8).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_alphanumeric()))
}

/// 문서 속성 및 보호 설정 업데이트용 구조체 (`Command::SetMetaProperties`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaProperties {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keywords: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub finalized: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password_hash: Option<String>,
}

impl MetaProperties {
    pub fn from_meta(m: &Meta) -> Self {
        Self {
            title: m.title.clone(),
            author: m.author.clone(),
            subject: m.subject.clone(),
            keywords: m.keywords.clone(),
            category: m.category.clone(),
            finalized: m.finalized,
            read_only: m.read_only,
            password_hash: m.password_hash.clone(),
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.title.trim().is_empty() || self.title.chars().count() > 200 {
            return Err("문서 제목은 1~200자여야 함".into());
        }
        if self.author.as_deref().is_some_and(|s| s.chars().count() > 120) {
            return Err("작성자는 120자까지".into());
        }
        if self.subject.as_deref().is_some_and(|s| s.chars().count() > 300) {
            return Err("주제/설명은 300자까지".into());
        }
        if self.category.as_deref().is_some_and(|s| s.chars().count() > 120) {
            return Err("범주는 120자까지".into());
        }
        if self.keywords.len() > 50 || self.keywords.iter().any(|k| k.chars().count() > 60) {
            return Err("키워드는 최대 50개, 각 60자까지".into());
        }
        if let Some(h) = self.password_hash.as_deref()
            && !h.is_empty()
            && (h.len() > 128 || !h.chars().all(|c| c.is_ascii_hexdigit()))
        {
            return Err("비밀번호 해시 형식이 올바르지 않음".into());
        }
        Ok(())
    }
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

/// 메모 답글 하나.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoReply {
    pub id: Id,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    /// ISO 8601 문자열.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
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
    /// 해결됨 표시.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub resolved: bool,
    /// 답글 스레드.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub replies: Vec<MemoReply>,
    /// 연결된 요소 id (없으면 슬라이드 전체 메모).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element_id: Option<Id>,
}

fn is_true(b: &bool) -> bool {
    *b
}

pub(super) fn default_true() -> bool {
    true
}
pub(super) fn one() -> f32 {
    1.0
}
pub(super) fn half() -> f32 {
    0.5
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
    /// 사용자 지정 개체 이름 (선택 창·애니메이션 창 표시용).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// 개체 숨기기 (선택 창 눈 아이콘: 편집 화면과 내보내기·쇼에서 숨김).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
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

/// 사용자 지정 쇼: 덱 안의 슬라이드 일부를 원하는 순서대로 골라 발표한다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomShow {
    pub id: Id,
    pub name: String,
    #[serde(default)]
    pub slide_ids: Vec<Id>,
}

/// 슬라이드 쇼 진행 방식.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ShowKind {
    /// 발표자가 전체 화면으로 진행 (기본)
    #[default]
    Speaker,
    /// 창 / 웹 형식으로 진행 (전체 화면 강제 안 함)
    Window,
    /// 대화형 자동 진행(키오스크): 클릭·키 넘김을 막고 처음부터 끝까지 반복
    Kiosk,
}

impl ShowKind {
    pub fn is_speaker(&self) -> bool {
        *self == ShowKind::Speaker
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
    /// 쇼 진행 방식 (발표자 / 웹 창 / 키오스크).
    #[serde(default, skip_serializing_if = "ShowKind::is_speaker")]
    pub kind: ShowKind,
    /// 표시할 시작 슬라이드 번호 (1부터 시작, None 이면 1).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slide_from: Option<u32>,
    /// 표시할 끝 슬라이드 번호 (1부터 시작, None 이면 마지막).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slide_to: Option<u32>,
    /// 활성화된 사용자 지정 쇼 id (설정 시 해당 쇼의 순서대로 재생).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_custom_show: Option<Id>,
    /// 녹음 설명(오디오) 없이 실행.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub without_narration: bool,
    /// 애니메이션 없이 실행.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub without_animation: bool,
    /// 슬라이드 자동 넘김 시간(advance_after_ms) 사용 여부.
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    pub use_timings: bool,
    /// 미디어 요소에 재생 컨트롤 막대 표시 여부.
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    pub show_media_controls: bool,
    /// 사용자 지정 쇼 목록.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub custom_shows: Vec<CustomShow>,
}

impl Default for ShowSettings {
    fn default() -> Self {
        Self {
            loop_until_esc: false,
            fit: StageFit::default(),
            tools: true,
            pen_color: None,
            laser_color: None,
            kind: ShowKind::default(),
            slide_from: None,
            slide_to: None,
            active_custom_show: None,
            without_narration: false,
            without_animation: false,
            use_timings: true,
            show_media_controls: true,
            custom_shows: Vec::new(),
        }
    }
}

impl ShowSettings {
    pub fn validate(&self) -> Result<(), String> {
        if self.slide_from == Some(0) || self.slide_to == Some(0) {
            return Err("슬라이드 범위는 1번 이상이어야 함".into());
        }
        if let (Some(from), Some(to)) = (self.slide_from, self.slide_to)
            && to < from
        {
            return Err("끝 슬라이드 번호는 시작 번호 이상이어야 함".into());
        }
        if self.custom_shows.len() > 64 {
            return Err("사용자 지정 쇼는 최대 64개까지 만들 수 있음".into());
        }
        let mut seen = std::collections::HashSet::new();
        for cs in &self.custom_shows {
            let id_ok =
                !cs.id.is_empty() && cs.id.len() <= 64 && cs.id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'));
            if !id_ok {
                return Err("사용자 지정 쇼 id 형식이 올바르지 않음".into());
            }
            if !seen.insert(cs.id.as_str()) {
                return Err("중복된 사용자 지정 쇼 id 가 있음".into());
            }
            let name = cs.name.trim();
            if name.is_empty() || name.chars().count() > 120 {
                return Err("사용자 지정 쇼 이름은 1~120자여야 함".into());
            }
        }
        Ok(())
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
                lang: None,
                author: None,
                subject: None,
                keywords: vec![],
                category: None,
                finalized: false,
                read_only: false,
                password_hash: None,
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
    /// v2 전용 기능(프레임·줌·카메오·코드 블록·컴포넌트·토큰·반응형·스크립트·스타일시트·구역)을 쓰면 2, 아니면 1.
    pub fn required_reader_version(&self) -> u32 {
        let uses_v2 = !self.tokens.is_empty()
            || !self.breakpoints.is_empty()
            || !self.script.is_empty()
            || !self.stylesheet.is_empty()
            || !self.sections.is_empty()
            || self.all_slides().flat_map(|s| s.elements.iter()).any(|el| {
                matches!(
                    el.content,
                    Content::Frame(_) | Content::Zoom(_) | Content::Cameo(_) | Content::Code(_)
                ) || el.web.component.is_some()
            });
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
            s.memos.iter().for_each(|m| {
                see(&m.id);
                m.replies.iter().for_each(|r| see(&r.id));
            });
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
