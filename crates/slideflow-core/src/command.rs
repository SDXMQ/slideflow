//! 편집 커맨드와 Undo/Redo.
//!
//! 모든 문서 변경은 [`Command`] 로 표현한다. `apply` 는 변경을 적용하고
//! 그 변경을 되돌리는 역(inverse) 커맨드를 돌려준다. [`Editor`] 는 역 커맨드를
//! 스택에 쌓아 Undo/Redo 를 구현한다.
//!
//! UI 경계 규칙 (DESIGN §3): 드래그·슬라이더 같은 고빈도 조작은 프런트에서
//! 임시 상태로 처리하고, 조작이 끝날 때 커맨드를 1회만 보낸다.

use serde::{Deserialize, Serialize};

use crate::model::{
    Animation, Background, Content, Effect, Element, Footer, Frame, Id, Presentation, ShowSettings, Size, Slide, Style, TextContent, Theme,
    Transition,
};
use crate::{Error, Result};

/// 문서 변경 커맨드. Undo/Redo 스택에 쌓이므로 값 복사를 유지한다.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Command {
    /// `index` 위치에 슬라이드 삽입 (None 이면 맨 뒤). `slide.id` 가 비어 있으면 새 id 발급.
    InsertSlide {
        index: Option<usize>,
        slide: Slide,
    },
    DeleteSlide {
        slide_id: Id,
    },
    MoveSlide {
        slide_id: Id,
        to_index: usize,
    },
    SetSlideBackground {
        slide_id: Id,
        background: Option<Background>,
    },
    SetSlideTransition {
        slide_id: Id,
        transition: Transition,
    },
    SetSlideNotes {
        slide_id: Id,
        notes: String,
    },

    /// 요소 삽입 (`index` None 이면 맨 위). `element.id` 가 비어 있으면 새 id 발급.
    InsertElement {
        slide_id: Id,
        index: Option<usize>,
        element: Element,
    },
    DeleteElement {
        element_id: Id,
    },
    /// 여러 요소의 frame 을 한 번에 설정 (이동/리사이즈/회전 공통, Undo 1단계).
    SetFrames {
        frames: Vec<(Id, Frame)>,
    },
    /// 같은 슬라이드 안에서 z-order 변경.
    SetZIndex {
        element_id: Id,
        index: usize,
    },
    SetStyle {
        element_id: Id,
        style: Style,
    },
    SetEffects {
        element_id: Id,
        effects: Vec<Effect>,
    },
    SetAnimations {
        element_id: Id,
        animations: Vec<Animation>,
    },
    SetTextContent {
        element_id: Id,
        content: TextContent,
    },

    /// 슬라이드 마스터와 기본 레이아웃을 만든다 (이미 있으면 그대로).
    InitMaster,
    /// 레이아웃 목록 통째로 교체 (InitMaster 의 역).
    SetLayouts {
        layouts: Vec<Slide>,
    },
    /// 레이아웃 삽입 (`index` None 이면 맨 뒤, 0 은 마스터 자리라 1 이상). id 가 비어 있으면 새로 짓는다.
    InsertLayout {
        index: Option<usize>,
        layout: Slide,
    },
    /// 레이아웃 삭제 (마스터는 못 지움). 그 레이아웃을 쓰던 슬라이드는 레이아웃 없음이 된다.
    DeleteLayout {
        layout_id: Id,
    },
    RenameLayout {
        layout_id: Id,
        name: String,
    },
    /// 슬라이드가 따르는 레이아웃과 배경 그래픽 숨기기 (레이아웃에도 숨기기를 쓸 수 있다).
    SetSlideLayout {
        slide_id: Id,
        layout: Option<Id>,
        hide_master: bool,
    },
    /// 레이아웃 적용·다시 설정: 개체 틀을 레이아웃 자리·서식으로, 없는 개체 틀은 더한다.
    ApplyLayout {
        slide_id: Id,
        layout_id: Id,
    },
    /// 슬라이드(또는 레이아웃)를 통째로 되돌린다 (ApplyLayout 의 역).
    RestoreSlide {
        slide: Slide,
    },

    /// 여러 커맨드를 Undo 1단계로 묶음.
    Batch {
        commands: Vec<Command>,
    },

    /// 슬라이드 메모 추가 (`index` None 이면 맨 뒤). `memo.id` 가 비어 있으면 새 id 발급.
    AddMemo {
        slide_id: Id,
        index: Option<usize>,
        memo: crate::model::Memo,
    },
    /// 같은 id 의 메모를 통째로 교체 (텍스트 수정 등).
    UpdateMemo {
        slide_id: Id,
        memo: crate::model::Memo,
    },
    DeleteMemo {
        slide_id: Id,
        memo_id: Id,
    },
    /// 슬라이드 하나의 머리글/바닥글 (None = 문서 기본값 따름).
    SetSlideFooter {
        slide_id: Id,
        footer: Option<Footer>,
    },
    /// 문서 기본 머리글/바닥글.
    SetDeckFooter {
        footer: Option<Footer>,
    },
    /// 문서 테마 교체 (디자인 탭 테마·색·글꼴·배경 모두 적용).
    SetTheme {
        theme: Theme,
    },
    /// 슬라이드 크기 변경. `resize` 로 기존 요소를 맞추는 방식을 고른다.
    SetSlideSize {
        size: Size,
        #[serde(default)]
        resize: ResizeMode,
    },
    /// 슬라이드 숨기기 (쇼·내보내기 탐색에서 건너뜀).
    SetSlideHidden {
        slide_id: Id,
        hidden: bool,
    },
    SetShowSettings {
        show: ShowSettings,
    },
    /// 슬라이드 상시(앰비언트) 배경 효과 설정 (None 이면 제거).
    SetSlideAmbient {
        slide_id: Id,
        ambient: Option<crate::model::AmbientEffect>,
    },
    /// 슬라이드의 요소 그룹 목록을 통째로 교체 (그룹 / 그룹 해제).
    SetSlideGroups {
        slide_id: Id,
        groups: Vec<Vec<Id>>,
    },
    /// 요소 내용을 통째로 교체 (표·차트·다이어그램·수식·3D 모델 편집). 종류는 바꿀 수 없다.
    SetContent {
        element_id: Id,
        content: Content,
    },
    /// 요소 내용을 다른 종류로 변환 (텍스트 → 다이어그램 등). 프레임과의 상호 변환은 불가.
    ConvertContent {
        element_id: Id,
        content: Content,
    },
    /// 문서 글꼴 목록 교체 (글꼴 추가·가져오기·빼기).
    SetFonts {
        fonts: Vec<crate::model::DocFont>,
    },
    /// 요소의 인터랙션 목록과 "처음에 숨기기" 교체.
    SetInteractions {
        element_id: Id,
        interactions: Vec<crate::model::Interaction>,
        start_hidden: bool,
    },
    /// 화면 채우기로 볼 때의 위치 기준. None 이면 절대 위치.
    SetAnchor {
        element_id: Id,
        anchor: Option<crate::model::Anchor>,
    },
    /// 가로세로 비율 고정 켜기/끄기.
    SetLockAspect {
        element_id: Id,
        lock: bool,
    },
    /// 개체 잠금 켜기/끄기 (편집 화면에서 옮기기·크기 조절 막기).
    SetLocked {
        element_id: Id,
        locked: bool,
    },
    /// 프론트엔드 모드: 요소의 HTML id·클래스·CSS 교체.
    SetWebProps {
        element_id: Id,
        web: crate::model::WebProps,
    },
    /// 구역 목록을 통째로 교체 (추가·이름 바꾸기·제거). 시작 슬라이드는 문서에 있어야 한다.
    SetSections {
        sections: Vec<crate::model::Section>,
    },
    /// 프론트엔드 모드: 문서 스타일시트 교체.
    SetStylesheet {
        stylesheet: String,
    },
    /// 문서 메타데이터 (제목·문서 언어 코드) 변경. `lang` 에 빈 문자열을 주면 언어 설정을 지운다.
    SetDocMeta {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        lang: Option<String>,
    },
    /// 프론트엔드 모드: 사용자 스크립트(JS) 교체. 내보낸 웹의 js/app.js 가 된다.
    SetScript {
        script: String,
    },
    /// 프론트엔드 모드: 컴포넌트 연결 바꾸기 (원본 만들기·이름·재정의). None 이면 연결을 끊는다.
    SetComponent {
        element_id: Id,
        component: Option<crate::model::ComponentRef>,
    },
    /// 원본 컴포넌트의 인스턴스를 슬라이드에 넣는다 (부품은 Editor 가 원본에 맞춰 넣는다).
    InsertInstance {
        slide_id: Id,
        main_id: Id,
        x: f32,
        y: f32,
    },
    /// 인스턴스와 그 부품의 컴포넌트 연결을 끊어 보통 개체로.
    DetachInstance {
        element_id: Id,
    },
    /// 인스턴스와 그 부품의 재정의를 지워 원본을 다시 따르게.
    ResetOverrides {
        element_id: Id,
    },
    /// 프론트엔드 모드: 디자인 토큰 목록 교체. `renames` 는 (옛 이름, 새 이름).
    /// 지운 토큰을 쓰던 곳은 마지막 값으로, 이름을 바꾼 토큰을 쓰던 곳은 새 이름으로 바뀐다.
    SetTokens {
        tokens: Vec<crate::model::DesignToken>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        renames: Vec<(String, String)>,
    },
    /// 요소를 id 로 찾아 통째로 되돌린다 (토큰 바꾸기의 Undo 용).
    RestoreElements {
        elements: Vec<Element>,
    },
    /// 프론트엔드 모드: 반응형 중단점 목록 교체 (태블릿·모바일).
    SetBreakpoints {
        breakpoints: Vec<crate::model::Breakpoint>,
    },
    /// 요소의 중단점별 재정의 교체 (숨기기·CSS·위치 지우기).
    SetResponsive {
        element_id: Id,
        responsive: Vec<crate::model::ResponsiveStyle>,
    },
    /// 중단점 미리보기에서 옮기거나 크기를 바꾼 위치·크기 (데스크톱 frame 은 그대로).
    SetResponsiveFrames {
        breakpoint: crate::model::BreakpointKind,
        frames: Vec<(Id, Frame)>,
    },
    /// 개체 이름 변경 (선택 창). None 또는 빈 문자열이면 이름 지움.
    SetElementName {
        element_id: Id,
        name: Option<String>,
    },
    /// 개체 숨기기 (편집 화면·내보내기·쇼에서 숨김).
    SetElementHidden {
        element_id: Id,
        hidden: bool,
    },
    /// 문서 메타 속성(제목·작성자·주제·키워드·범주)과 보호 설정 교체.
    SetMetaProperties {
        props: crate::model::MetaProperties,
    },
}

/// 슬라이드 크기 변경 시 기존 요소 처리.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResizeMode {
    /// 요소를 그대로 둔다 (Undo 내부용).
    #[default]
    Keep,
    /// 맞춤 확인: 새 크기 안에 들어가도록 균등 축소/확대 후 가운데 정렬 (글자 크기 포함).
    Scale,
    /// 최대화: 크기는 그대로, 가운데 기준으로 옮긴 뒤 슬라이드 안으로 당긴다.
    Clamp,
}

/// 허용 슬라이드 크기 (px).
pub const SLIDE_SIZE_RANGE: std::ops::RangeInclusive<u32> = 100..=7680;

impl Command {
    /// 커맨드를 적용하고 역 커맨드를 반환. 실패하면 문서는 변경되지 않는다.
    pub fn apply(self, doc: &mut Presentation) -> Result<Command> {
        use Command::*;
        // 무한대·NaN 이 문서에 들어가면 저장한 파일을 다시 열 수 없다 (JSON 에서 null 이 됨).
        if crate::finite::has_non_finite(&self) {
            return Err(Error::Invalid("숫자 값이 너무 크거나 올바르지 않음".into()));
        }
        Ok(match self {
            InsertSlide { index, mut slide } => {
                if slide.id.is_empty() {
                    slide.id = doc.next_id("s");
                } else if doc.slide(&slide.id).is_some() {
                    return Err(Error::Invalid(format!("슬라이드 id 중복: {}", slide.id)));
                }
                // 이미 문서에 있거나 슬라이드 안에서 겹치는 요소 id 는 새로 짓고,
                // 그 요소를 가리키는 그룹·인터랙션 대상도 같이 바꾼다 (슬라이드 복제·붙여넣기).
                assign_element_ids(doc, &mut slide);
                let index = index.unwrap_or(doc.slides.len()).min(doc.slides.len());
                let slide_id = slide.id.clone();
                doc.slides.insert(index, slide);
                DeleteSlide { slide_id }
            }
            InitMaster => {
                if !doc.layouts.is_empty() {
                    return Ok(Batch { commands: vec![] });
                }
                doc.ensure_master();
                SetLayouts { layouts: vec![] }
            }
            SetLayouts { layouts } => SetLayouts {
                layouts: std::mem::replace(&mut doc.layouts, layouts),
            },
            InsertLayout { index, mut layout } => {
                if doc.layouts.is_empty() {
                    return Err(Error::Invalid("마스터가 없음".into()));
                }
                if layout.id.is_empty() || doc.slide(&layout.id).is_some() {
                    layout.id = doc.next_id("l");
                }
                assign_element_ids(doc, &mut layout);
                let n = doc.layouts.len();
                let index = index.unwrap_or(n).clamp(1, n);
                let layout_id = layout.id.clone();
                doc.layouts.insert(index, layout);
                DeleteLayout { layout_id }
            }
            DeleteLayout { layout_id } => {
                let index = doc
                    .layouts
                    .iter()
                    .position(|l| l.id == layout_id)
                    .ok_or_else(|| Error::NotFound(layout_id.clone()))?;
                if index == 0 {
                    return Err(Error::Invalid("마스터는 삭제할 수 없음".into()));
                }
                let layout = doc.layouts.remove(index);
                let mut inverse = vec![InsertLayout {
                    index: Some(index),
                    layout,
                }];
                for s in doc.slides.iter_mut().filter(|s| s.layout.as_deref() == Some(layout_id.as_str())) {
                    s.layout = None;
                    inverse.push(SetSlideLayout {
                        slide_id: s.id.clone(),
                        layout: Some(layout_id.clone()),
                        hide_master: s.hide_master,
                    });
                }
                Batch { commands: inverse }
            }
            RenameLayout { layout_id, name } => {
                let l = doc
                    .layouts
                    .iter_mut()
                    .find(|l| l.id == layout_id)
                    .ok_or_else(|| Error::NotFound(layout_id.clone()))?;
                let name = name.trim().to_string();
                let old = std::mem::replace(&mut l.name, (!name.is_empty()).then_some(name));
                RenameLayout {
                    layout_id,
                    name: old.unwrap_or_default(),
                }
            }
            SetSlideLayout {
                slide_id,
                layout,
                hide_master,
            } => {
                if let Some(l) = &layout
                    && !doc.is_layout(l)
                {
                    return Err(Error::NotFound(l.clone()));
                }
                let s = slide_mut(doc, &slide_id)?;
                let old_layout = std::mem::replace(&mut s.layout, layout);
                let old_hide = std::mem::replace(&mut s.hide_master, hide_master);
                SetSlideLayout {
                    slide_id,
                    layout: old_layout,
                    hide_master: old_hide,
                }
            }
            ApplyLayout { slide_id, layout_id } => {
                let before = doc.slide(&slide_id).cloned().ok_or_else(|| Error::NotFound(slide_id.clone()))?;
                doc.apply_layout(&slide_id, &layout_id)?;
                RestoreSlide { slide: before }
            }
            RestoreSlide { slide } => {
                let s = slide_mut(doc, &slide.id)?;
                RestoreSlide {
                    slide: std::mem::replace(s, slide),
                }
            }
            DeleteSlide { slide_id } => {
                let index = slide_index(doc, &slide_id)?;
                if doc.slides.len() == 1 {
                    return Err(Error::Invalid("마지막 슬라이드는 삭제할 수 없음".into()));
                }
                let slide = doc.slides.remove(index);
                InsertSlide { index: Some(index), slide }
            }
            MoveSlide { slide_id, to_index } => {
                let from = slide_index(doc, &slide_id)?;
                let to = to_index.min(doc.slides.len() - 1);
                let slide = doc.slides.remove(from);
                doc.slides.insert(to, slide);
                MoveSlide { slide_id, to_index: from }
            }
            SetSlideBackground { slide_id, background } => {
                let s = slide_mut(doc, &slide_id)?;
                let old = std::mem::replace(&mut s.background, background);
                SetSlideBackground { slide_id, background: old }
            }
            SetSlideTransition { slide_id, transition } => {
                let s = slide_mut(doc, &slide_id)?;
                let old = std::mem::replace(&mut s.transition, transition);
                SetSlideTransition { slide_id, transition: old }
            }
            SetSlideNotes { slide_id, notes } => {
                let s = slide_mut(doc, &slide_id)?;
                let old = std::mem::replace(&mut s.notes, notes);
                SetSlideNotes { slide_id, notes: old }
            }
            InsertElement {
                slide_id,
                index,
                mut element,
            } => {
                validate_content(&element.content)?;
                if element.id.is_empty() {
                    element.id = doc.next_id("e");
                } else if doc.element(&element.id).is_some() {
                    return Err(Error::Invalid(format!("요소 id 중복: {}", element.id)));
                }
                if let Content::Frame(fc) = &mut element.content {
                    crate::tokens::sanitize_layout(doc, &mut fc.layout.tokens);
                }
                let s = slide_mut(doc, &slide_id)?;
                if let Content::Frame(fc) = &mut element.content {
                    crate::layout::sanitize_children(s, &element.id, &mut fc.children);
                }
                let index = index.unwrap_or(s.elements.len()).min(s.elements.len());
                let element_id = element.id.clone();
                s.elements.insert(index, element);
                DeleteElement { element_id }
            }
            DeleteElement { element_id } => {
                let (si, ei) = locate(doc, &element_id)?;
                let slide = doc.slide_at_mut(si);
                let element = slide.elements.remove(ei);
                InsertElement {
                    slide_id: slide.id.clone(),
                    index: Some(ei),
                    element,
                }
            }
            SetFrames { frames } => {
                // 모두 검증한 뒤 적용 (부분 적용 방지).
                for (id, f) in &frames {
                    locate(doc, id)?;
                    if !(f.w.is_finite() && f.h.is_finite() && f.x.is_finite() && f.y.is_finite() && f.rotation.is_finite()) {
                        return Err(Error::Invalid(format!("잘못된 frame: {id}")));
                    }
                }
                let mut old = Vec::with_capacity(frames.len());
                for (id, mut f) in frames {
                    f.w = f.w.max(1.0);
                    f.h = f.h.max(1.0);
                    f.rotation = f.rotation.rem_euclid(360.0);
                    let el = doc.element_mut(&id).expect("검증됨");
                    let prev = std::mem::replace(&mut el.frame, f);
                    // 레이아웃 개체 틀이면 손대지 않은 슬라이드 개체 틀도 따라 옮긴다
                    crate::master::follow_layout(doc, &id, |e| e.frame == prev, |e| e.frame = f);
                    old.push((id, prev));
                }
                // 같은 id 가 두 번 오면 첫 값이 진짜 이전 값이다. 역순으로 두어 되돌릴 때 마지막에 적용되게 한다.
                old.reverse();
                SetFrames { frames: old }
            }
            SetZIndex { element_id, index } => {
                let (si, ei) = locate(doc, &element_id)?;
                let els = &mut doc.slide_at_mut(si).elements;
                let to = index.min(els.len() - 1);
                let el = els.remove(ei);
                els.insert(to, el);
                SetZIndex { element_id, index: ei }
            }
            SetStyle { element_id, style } => {
                if let crate::model::Fill::Image { asset_id, .. } = &style.fill
                    && !doc.asset(asset_id).is_some_and(|a| a.kind == crate::model::AssetKind::Image)
                {
                    return Err(Error::Invalid(format!("그림 채우기 에셋 없음: {asset_id}")));
                }
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.style, style.clone());
                crate::master::follow_layout(doc, &element_id, |e| e.style == old, |e| e.style = style.clone());
                SetStyle { element_id, style: old }
            }
            SetEffects { element_id, effects } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.effects, effects);
                SetEffects { element_id, effects: old }
            }
            SetAnimations { element_id, animations } => {
                if animations.len() > 200 || animations.iter().any(|a| !a.is_valid()) {
                    return Err(Error::Invalid("애니메이션 값이 올바르지 않습니다".into()));
                }
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.animations, animations);
                SetAnimations {
                    element_id,
                    animations: old,
                }
            }
            SetTextContent { element_id, content } => {
                validate_text(&content)?;
                let el = element_mut(doc, &element_id)?;
                match &mut el.content {
                    crate::model::Content::Text(t) => {
                        let old = std::mem::replace(t, content);
                        SetTextContent { element_id, content: old }
                    }
                    _ => return Err(Error::Invalid(format!("텍스트 요소가 아님: {element_id}"))),
                }
            }
            Batch { commands } => {
                let mut inverses = Vec::with_capacity(commands.len());
                for cmd in commands {
                    match cmd.apply(doc) {
                        Ok(inv) => inverses.push(inv),
                        Err(e) => {
                            // 이미 적용된 것 되돌림.
                            for inv in inverses.into_iter().rev() {
                                let _ = inv.apply(doc);
                            }
                            return Err(e);
                        }
                    }
                }
                inverses.reverse();
                Batch { commands: inverses }
            }
            AddMemo { slide_id, index, mut memo } => {
                slide_index(doc, &slide_id)?;
                if memo.id.is_empty() {
                    memo.id = doc.next_id("m");
                }
                let s = slide_mut(doc, &slide_id)?;
                if s.memos.iter().any(|m| m.id == memo.id) {
                    return Err(Error::Invalid(format!("메모 id 중복: {}", memo.id)));
                }
                let index = index.unwrap_or(s.memos.len()).min(s.memos.len());
                let memo_id = memo.id.clone();
                s.memos.insert(index, memo);
                DeleteMemo { slide_id, memo_id }
            }
            UpdateMemo { slide_id, memo } => {
                let s = slide_mut(doc, &slide_id)?;
                let m = s
                    .memos
                    .iter_mut()
                    .find(|m| m.id == memo.id)
                    .ok_or_else(|| Error::NotFound(memo.id.clone()))?;
                let old = std::mem::replace(m, memo);
                UpdateMemo { slide_id, memo: old }
            }
            DeleteMemo { slide_id, memo_id } => {
                let s = slide_mut(doc, &slide_id)?;
                let index = s
                    .memos
                    .iter()
                    .position(|m| m.id == memo_id)
                    .ok_or_else(|| Error::NotFound(memo_id.clone()))?;
                let memo = s.memos.remove(index);
                AddMemo {
                    slide_id,
                    index: Some(index),
                    memo,
                }
            }
            SetSlideFooter { slide_id, footer } => {
                let s = slide_mut(doc, &slide_id)?;
                let old = std::mem::replace(&mut s.footer, footer);
                SetSlideFooter { slide_id, footer: old }
            }
            SetDeckFooter { footer } => {
                let old = std::mem::replace(&mut doc.footer, footer);
                SetDeckFooter { footer: old }
            }
            SetTheme { theme } => {
                let old = std::mem::replace(&mut doc.theme, theme);
                SetTheme { theme: old }
            }
            SetSlideSize { size, resize } => set_slide_size(doc, size, resize)?,
            SetSlideHidden { slide_id, hidden } => {
                let s = slide_mut(doc, &slide_id)?;
                let old = std::mem::replace(&mut s.hidden, hidden);
                SetSlideHidden { slide_id, hidden: old }
            }
            SetShowSettings { show } => {
                show.validate().map_err(Error::Invalid)?;
                let old = std::mem::replace(&mut doc.show, show);
                SetShowSettings { show: old }
            }
            SetSlideAmbient { slide_id, ambient } => {
                let s = slide_mut(doc, &slide_id)?;
                let old = std::mem::replace(&mut s.ambient, ambient);
                SetSlideAmbient { slide_id, ambient: old }
            }
            SetSlideGroups { slide_id, groups } => {
                let s = slide_mut(doc, &slide_id)?;
                // 2개 이상, 이 슬라이드에 있는 요소만, 한 요소는 한 그룹에만
                let mut seen = std::collections::HashSet::new();
                for g in &groups {
                    if g.len() < 2 {
                        return Err(Error::Invalid("그룹은 요소 2개 이상".into()));
                    }
                    for id in g {
                        if !s.elements.iter().any(|e| &e.id == id) {
                            return Err(Error::NotFound(id.clone()));
                        }
                        if !seen.insert(id.clone()) {
                            return Err(Error::Invalid(format!("요소가 두 그룹에 들어 있음: {id}")));
                        }
                    }
                }
                let old = std::mem::replace(&mut s.groups, groups);
                SetSlideGroups { slide_id, groups: old }
            }
            SetContent { element_id, mut content } => {
                validate_content(&content)?;
                if let Content::Frame(fc) = &mut content {
                    let (si, _) = locate(doc, &element_id)?;
                    crate::layout::sanitize_children(doc.slide_at(si), &element_id, &mut fc.children);
                    crate::tokens::sanitize_layout(doc, &mut fc.layout.tokens);
                }
                let el = element_mut(doc, &element_id)?;
                // 도형 ↔ 경로 도형은 서로 바꿀 수 있다 (점 편집·원래 도형으로)
                let shape_like = |c: &Content| matches!(c, Content::Shape { .. } | Content::Path(_));
                if std::mem::discriminant(&el.content) != std::mem::discriminant(&content)
                    && !(shape_like(&el.content) && shape_like(&content))
                {
                    return Err(Error::Invalid(format!("요소 종류를 바꿀 수 없음: {element_id}")));
                }
                let old = std::mem::replace(&mut el.content, content);
                SetContent { element_id, content: old }
            }
            ConvertContent { element_id, content } => {
                validate_content(&content)?;
                let el = element_mut(doc, &element_id)?;
                if matches!(el.content, Content::Frame(_)) || matches!(content, Content::Frame(_)) {
                    return Err(Error::Invalid("프레임은 다른 종류로 변환할 수 없음".into()));
                }
                let old = std::mem::replace(&mut el.content, content);
                ConvertContent { element_id, content: old }
            }
            SetFonts { fonts } => {
                for f in &fonts {
                    if f.family.trim().is_empty() || f.family.len() > 120 {
                        return Err(Error::Invalid("글꼴 이름이 비었거나 너무 깁니다".into()));
                    }
                    for file in &f.files {
                        if doc.asset(&file.asset_id).is_none() {
                            return Err(Error::Invalid(format!("글꼴 파일 에셋 없음: {}", file.asset_id)));
                        }
                    }
                }
                let old = std::mem::replace(&mut doc.fonts, fonts);
                SetFonts { fonts: old }
            }
            SetInteractions {
                element_id,
                interactions,
                start_hidden,
            } => {
                if interactions.len() > 50 || interactions.iter().any(|i| !i.action.is_valid()) {
                    return Err(Error::Invalid(
                        "인터랙션이 너무 많거나 링크가 올바르지 않습니다 (http·https·mailto 만)".into(),
                    ));
                }
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.interactions, interactions);
                let old_hidden = std::mem::replace(&mut el.start_hidden, start_hidden);
                SetInteractions {
                    element_id,
                    interactions: old,
                    start_hidden: old_hidden,
                }
            }
            SetAnchor { element_id, anchor } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.anchor, anchor);
                SetAnchor { element_id, anchor: old }
            }
            SetLockAspect { element_id, lock } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.lock_aspect, lock);
                SetLockAspect { element_id, lock: old }
            }
            SetLocked { element_id, locked } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.locked, locked);
                SetLocked { element_id, locked: old }
            }
            SetWebProps { element_id, web } => {
                let web = crate::model::validate_web_props(web)?;
                if !web.html_id.is_empty()
                    && doc
                        .slides
                        .iter()
                        .flat_map(|sl| &sl.elements)
                        .any(|e| e.id != element_id && e.web.html_id == web.html_id)
                {
                    return Err(Error::Invalid(format!("다른 요소가 이미 쓰는 HTML id 예요: {}", web.html_id)));
                }
                let el = element_mut(doc, &element_id)?;
                // 컴포넌트 연결은 SetComponent 로만 바꾼다
                let mut web = web;
                web.component = el.web.component.clone();
                // 반응형 재정의도 SetResponsive 로만
                web.responsive = el.web.responsive.clone();
                let old = std::mem::replace(&mut el.web, web);
                SetWebProps { element_id, web: old }
            }
            SetComponent { element_id, component } => {
                let component = component.map(|c| crate::components::validate(&element_id, c)).transpose()?;
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.web.component, component);
                SetComponent {
                    element_id,
                    component: old,
                }
            }
            InsertInstance { slide_id, main_id, x, y } => {
                let main = doc.element(&main_id).ok_or_else(|| Error::NotFound(main_id.clone()))?.clone();
                if !matches!(main.web.component, Some(crate::model::ComponentRef::Main { .. })) {
                    return Err(Error::Invalid("원본 컴포넌트가 아니에요".into()));
                }
                if !x.is_finite() || !y.is_finite() {
                    return Err(Error::Invalid("위치가 잘못됐어요".into()));
                }
                let id = doc.next_id("e");
                let el = crate::components::new_instance(&main, id.clone(), x, y);
                slide_mut(doc, &slide_id)?.elements.push(el);
                DeleteElement { element_id: id }
            }
            DetachInstance { element_id } => instance_links(doc, &element_id, true)?,
            ResetOverrides { element_id } => instance_links(doc, &element_id, false)?,
            SetSections { sections } => {
                validate_sections(doc, &sections)?;
                let old = std::mem::replace(&mut doc.sections, sections);
                SetSections { sections: old }
            }
            SetTokens { tokens, renames } => set_tokens(doc, tokens, renames)?,
            SetBreakpoints { breakpoints } => {
                let breakpoints = crate::responsive::validate_breakpoints(breakpoints)?;
                let old = std::mem::replace(&mut doc.breakpoints, breakpoints);
                SetBreakpoints { breakpoints: old }
            }
            SetResponsive { element_id, responsive } => {
                let responsive = crate::responsive::validate_responsive(responsive)?;
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.web.responsive, responsive);
                SetResponsive {
                    element_id,
                    responsive: old,
                }
            }
            SetResponsiveFrames { breakpoint, frames } => {
                let mut undo = Vec::with_capacity(frames.len());
                for (id, f) in &frames {
                    if ![f.x, f.y, f.w, f.h, f.rotation].iter().all(|v| v.is_finite()) || f.w < 0.0 || f.h < 0.0 {
                        return Err(Error::Invalid(format!("frame 값이 잘못됨: {id}")));
                    }
                    element_mut(doc, id)?;
                }
                for (id, f) in frames {
                    let el = element_mut(doc, &id)?;
                    let old = el.web.responsive.clone();
                    match el.web.responsive.iter_mut().find(|r| r.breakpoint == breakpoint) {
                        Some(r) => r.frame = Some(f),
                        None => {
                            el.web.responsive.push(crate::model::ResponsiveStyle {
                                breakpoint,
                                frame: Some(f),
                                hidden: false,
                                css: String::new(),
                            });
                            el.web.responsive.sort_by_key(|r| r.breakpoint);
                        }
                    }
                    undo.push(SetResponsive {
                        element_id: id,
                        responsive: old,
                    });
                }
                undo.reverse();
                Batch { commands: undo }
            }
            RestoreElements { elements } => RestoreElements {
                elements: crate::tokens::replace_elements(doc, elements)?,
            },
            SetStylesheet { stylesheet } => {
                if stylesheet.len() > crate::model::STYLESHEET_MAX {
                    return Err(Error::Invalid("스타일시트가 너무 깁니다".into()));
                }
                let old = std::mem::replace(&mut doc.stylesheet, stylesheet);
                SetStylesheet { stylesheet: old }
            }
            SetDocMeta { title, lang } => {
                if let Some(ref t) = title
                    && t.chars().count() > 500
                {
                    return Err(Error::Invalid("문서 제목이 너무 깁니다".into()));
                }
                if let Some(ref l) = lang {
                    let trimmed = l.trim();
                    if !trimmed.is_empty() && !crate::model::is_valid_lang(trimmed) {
                        return Err(Error::Invalid("언어 코드가 올바르지 않음 (예: ko, en, en-US)".into()));
                    }
                }
                let prev_title = title.map(|t| std::mem::replace(&mut doc.meta.title, t));
                let prev_lang = lang.map(|l| {
                    let next = {
                        let s = l.trim();
                        if s.is_empty() { None } else { Some(s.to_string()) }
                    };
                    std::mem::replace(&mut doc.meta.lang, next).unwrap_or_default()
                });
                SetDocMeta {
                    title: prev_title,
                    lang: prev_lang,
                }
            }
            SetScript { script } => {
                if script.len() > crate::model::SCRIPT_MAX {
                    return Err(Error::Invalid("스크립트가 너무 깁니다".into()));
                }
                let old = std::mem::replace(&mut doc.script, script);
                SetScript { script: old }
            }
            SetElementName { element_id, name } => {
                let clean = name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                if clean.as_ref().is_some_and(|s| s.chars().count() > 120) {
                    return Err(Error::Invalid("개체 이름은 120자까지".into()));
                }
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.name, clean);
                SetElementName { element_id, name: old }
            }
            SetElementHidden { element_id, hidden } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.hidden, hidden);
                SetElementHidden { element_id, hidden: old }
            }
            SetMetaProperties { mut props } => {
                props.title = props.title.trim().to_string();
                props.author = props.author.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                props.subject = props.subject.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                props.category = props.category.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                props.keywords = props
                    .keywords
                    .into_iter()
                    .map(|k| k.trim().to_string())
                    .filter(|k| !k.is_empty())
                    .collect();
                props.password_hash = props.password_hash.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                props.validate().map_err(Error::Invalid)?;
                let prev = crate::model::MetaProperties::from_meta(&doc.meta);
                doc.meta.title = props.title;
                doc.meta.author = props.author;
                doc.meta.subject = props.subject;
                doc.meta.keywords = props.keywords;
                doc.meta.category = props.category;
                doc.meta.finalized = props.finalized;
                doc.meta.read_only = props.read_only;
                doc.meta.password_hash = props.password_hash;
                SetMetaProperties { props: prev }
            }
        })
    }
}

/// 구역 검사: id·시작 슬라이드 중복 없음, 이름은 비지 않고 너무 길지 않음, 시작 슬라이드가 문서에 있음.
fn validate_sections(doc: &Presentation, sections: &[crate::model::Section]) -> Result<()> {
    let mut ids = std::collections::HashSet::new();
    let mut firsts = std::collections::HashSet::new();
    for s in sections {
        let name = s.name.trim();
        if s.id.is_empty() || !ids.insert(s.id.as_str()) {
            return Err(Error::Invalid(format!("구역 id 가 비었거나 겹칩니다: {:?}", s.id)));
        }
        if name.is_empty() || name.chars().count() > crate::model::SECTION_NAME_MAX {
            return Err(Error::Invalid("구역 이름이 비었거나 너무 깁니다".into()));
        }
        if !firsts.insert(s.first.as_str()) {
            return Err(Error::Invalid("두 구역이 같은 슬라이드에서 시작합니다".into()));
        }
        if !doc.slides.iter().any(|x| x.id == s.first) {
            return Err(Error::NotFound(s.first.clone()));
        }
    }
    Ok(())
}

/// 슬라이드 크기 변경. 역 커맨드는 이전 크기(Keep) + 바뀐 frame·텍스트 원복 Batch.
fn set_slide_size(doc: &mut Presentation, size: Size, resize: ResizeMode) -> Result<Command> {
    if !SLIDE_SIZE_RANGE.contains(&size.width) || !SLIDE_SIZE_RANGE.contains(&size.height) {
        return Err(Error::Invalid(format!("슬라이드 크기 범위 밖: {}x{}", size.width, size.height)));
    }
    let old_size = std::mem::replace(&mut doc.meta.size, size);
    let mut inverse = vec![Command::SetSlideSize {
        size: old_size,
        resize: ResizeMode::Keep,
    }];
    let (ow, oh) = (old_size.width as f32, old_size.height as f32);
    let (nw, nh) = (size.width as f32, size.height as f32);
    if resize == ResizeMode::Keep || (ow == nw && oh == nh) {
        return Ok(Command::Batch { commands: inverse });
    }
    let mut old_frames = vec![];
    for slide in doc.slides.iter_mut().chain(doc.layouts.iter_mut()) {
        for el in &mut slide.elements {
            let f = el.frame;
            let mut nf = f;
            match resize {
                ResizeMode::Scale => {
                    let k = (nw / ow).min(nh / oh);
                    nf.x = f.x * k + (nw - ow * k) / 2.0;
                    nf.y = f.y * k + (nh - oh * k) / 2.0;
                    nf.w = (f.w * k).max(1.0);
                    nf.h = (f.h * k).max(1.0);
                    if let Content::Text(t) = &mut el.content {
                        let old = t.clone();
                        let mut changed = false;
                        for r in t.paragraphs.iter_mut().flat_map(|p| p.runs.iter_mut()) {
                            if let Some(sz) = &mut r.size {
                                *sz = (*sz * k * 10.0).round() / 10.0;
                                changed = true;
                            }
                        }
                        if changed {
                            inverse.push(Command::SetTextContent {
                                element_id: el.id.clone(),
                                content: old,
                            });
                        }
                    }
                }
                ResizeMode::Clamp => {
                    nf.x = clamp_axis(f.x + (nw - ow) / 2.0, f.w, nw);
                    nf.y = clamp_axis(f.y + (nh - oh) / 2.0, f.h, nh);
                }
                ResizeMode::Keep => unreachable!(),
            }
            if nf != f {
                old_frames.push((el.id.clone(), f));
                el.frame = nf;
            }
        }
    }
    if !old_frames.is_empty() {
        inverse.push(Command::SetFrames { frames: old_frames });
    }
    Ok(Command::Batch { commands: inverse })
}

/// 텍스트 상자 설정 검사 (다단 1~3, 단 간격 0..=500px).
fn validate_text(t: &TextContent) -> Result<()> {
    if let Some(cols) = t.columns
        && !(1..=3).contains(&cols)
    {
        return Err(Error::Invalid("단 수는 1~3까지 설정할 수 있음".into()));
    }
    if let Some(gap) = t.column_gap
        && (!gap.is_finite() || !(0.0..=500.0).contains(&gap))
    {
        return Err(Error::Invalid("단 간격은 0~500px 사이여야 함".into()));
    }
    Ok(())
}

/// 개체 내용 검사 (삽입·교체 공통).
pub(crate) fn validate_content(content: &Content) -> Result<()> {
    match content {
        Content::Text(t) => validate_text(t),
        Content::Table(t) => t.validate().map_err(Error::Invalid),
        Content::Chart(c) => c.validate().map_err(Error::Invalid),
        Content::Diagram(d) => d.validate().map_err(Error::Invalid),
        Content::Equation(e) => e.validate().map_err(Error::Invalid),
        Content::Model3d(m) => m.validate().map_err(Error::Invalid),
        Content::Code(c) => c.validate().map_err(Error::Invalid),
        Content::Frame(f) => f.validate().map_err(Error::Invalid),
        Content::Zoom(z) => z.validate().map_err(Error::Invalid),
        Content::Path(p) => p.validate().map_err(Error::Invalid),
        Content::Video { media, .. } | Content::Audio { media, .. } => media.validate().map_err(Error::Invalid),
        _ => Ok(()),
    }
}

/// 요소가 슬라이드보다 작으면 안쪽으로 당기고, 크면 가운데 정렬.
fn clamp_axis(pos: f32, len: f32, max: f32) -> f32 {
    if len >= max { (max - len) / 2.0 } else { pos.clamp(0.0, max - len) }
}

/// 비었거나 이미 문서에 있거나 슬라이드 안에서 겹치는 요소 id 는 새로 짓고,
/// 그 요소를 가리키는 그룹·인터랙션 대상도 같이 바꾼다 (슬라이드 복제·붙여넣기·레이아웃 삽입).
fn assign_element_ids(doc: &mut Presentation, slide: &mut Slide) {
    let mut renamed: std::collections::HashMap<Id, Id> = Default::default();
    let mut seen: std::collections::HashSet<Id> = Default::default();
    for el in &mut slide.elements {
        if el.id.is_empty() || doc.element(&el.id).is_some() || seen.contains(&el.id) {
            let new_id = doc.next_id("e");
            if !el.id.is_empty() && !seen.contains(&el.id) {
                renamed.insert(el.id.clone(), new_id.clone());
            }
            el.id = new_id;
        }
        seen.insert(el.id.clone());
    }
    if !renamed.is_empty() {
        let map = |id: &mut Id| {
            if let Some(n) = renamed.get(id.as_str()) {
                *id = n.clone();
            }
        };
        for g in &mut slide.groups {
            g.iter_mut().for_each(map);
        }
        for el in &mut slide.elements {
            for it in &mut el.interactions {
                it.action.targets_mut().into_iter().for_each(map);
            }
            for a in &mut el.animations {
                a.more.trigger_el.iter_mut().for_each(map);
                if let Some(bt) = &mut a.bookmark_trigger {
                    map(&mut bt.media_id);
                }
            }
            if let Content::Frame(fc) = &mut el.content {
                fc.children.iter_mut().for_each(map);
            }
        }
    }
}

fn slide_index(doc: &Presentation, id: &str) -> Result<usize> {
    doc.slide_index(id).ok_or_else(|| Error::NotFound(id.to_string()))
}
fn slide_mut<'a>(doc: &'a mut Presentation, id: &str) -> Result<&'a mut Slide> {
    doc.slide_mut(id).ok_or_else(|| Error::NotFound(id.to_string()))
}
fn locate(doc: &Presentation, id: &str) -> Result<(usize, usize)> {
    doc.locate_element(id).ok_or_else(|| Error::NotFound(id.to_string()))
}
/// 토큰 목록 교체. 역커맨드: 옛 목록 + 바뀌기 전 요소들.
fn set_tokens(doc: &mut Presentation, tokens: Vec<crate::model::DesignToken>, renames: Vec<(String, String)>) -> Result<Command> {
    let tokens = crate::tokens::validate(tokens)?;
    let kept = |name: &str, kind| tokens.iter().any(|t| t.name == name && t.kind == kind);
    let mut map = std::collections::HashMap::new();
    for old in &doc.tokens {
        if kept(&old.name, old.kind) {
            continue;
        }
        let renamed = renames
            .iter()
            .find(|(from, to)| *from == old.name && kept(to, old.kind))
            .map(|(_, to)| to.clone());
        map.insert(old.name.clone(), (renamed, old.value.clone()));
    }
    let before = crate::tokens::rewrite(doc, &map);
    let old = std::mem::replace(&mut doc.tokens, tokens);
    let undo = Command::SetTokens {
        tokens: old,
        renames: vec![],
    };
    Ok(if before.is_empty() {
        undo
    } else {
        Command::Batch {
            commands: vec![undo, Command::RestoreElements { elements: before }],
        }
    })
}

/// 인스턴스(맨 위 + 부품)의 연결 끊기(detach) 또는 재정의 지우기. 역커맨드는 SetComponent 묶음.
fn instance_links(doc: &mut Presentation, element_id: &str, detach: bool) -> Result<Command> {
    let ids = crate::components::instance_nodes(doc, element_id);
    if ids.is_empty() {
        return Err(Error::Invalid("인스턴스가 아니에요".into()));
    }
    let mut commands = vec![];
    for id in ids {
        let cur = doc.element(&id).and_then(|e| e.web.component.clone());
        let next = if detach {
            None
        } else {
            cur.clone().map(|mut c| {
                if let Some(o) = c.overrides_mut() {
                    o.clear();
                }
                c
            })
        };
        if next != cur {
            commands.push(Command::SetComponent {
                element_id: id,
                component: next,
            });
        }
    }
    Command::Batch { commands }.apply(doc)
}

fn element_mut<'a>(doc: &'a mut Presentation, id: &str) -> Result<&'a mut Element> {
    doc.element_mut(id).ok_or_else(|| Error::NotFound(id.to_string()))
}

/// 문서 + Undo/Redo 스택.
#[derive(Debug, Clone)]
pub struct Editor {
    doc: Presentation,
    undo: Vec<Command>,
    redo: Vec<Command>,
    /// 마지막 저장 이후 변경 여부 판단용 리비전.
    revision: u64,
    saved_revision: u64,
    limit: usize,
}

impl Editor {
    pub const DEFAULT_UNDO_LIMIT: usize = 500;

    pub fn new(mut doc: Presentation) -> Self {
        // 오토 레이아웃 결과를 맞춰 둔다 (예전 파일·다른 프로그램이 고친 파일). 기록·변경 표시 없음.
        for (id, f) in crate::layout::relayout(&doc) {
            if let Some(el) = doc.element_mut(&id) {
                el.frame = f;
            }
        }
        Self {
            doc,
            undo: vec![],
            redo: vec![],
            revision: 0,
            saved_revision: 0,
            limit: Self::DEFAULT_UNDO_LIMIT,
        }
    }

    pub fn doc(&self) -> &Presentation {
        &self.doc
    }

    pub fn into_doc(self) -> Presentation {
        self.doc
    }

    pub fn apply(&mut self, cmd: Command) -> Result<()> {
        let before = crate::components::snapshot(&self.doc);
        let inverse = cmd.apply(&mut self.doc)?;
        let inverse = self.follow_up(&before, inverse);
        self.undo.push(inverse);
        if self.undo.len() > self.limit {
            self.undo.remove(0);
        }
        self.redo.clear();
        self.revision += 1;
        Ok(())
    }

    /// 직전 Undo 단계에 덧붙여 적용한다 (자동 맞춤처럼 방금 바꾼 것에 따라오는 조정).
    /// Undo 한 번이면 둘 다 되돌아간다. 되돌릴 단계가 없으면 기록 없이 적용한다.
    pub fn amend(&mut self, cmd: Command) -> Result<()> {
        let before = crate::components::snapshot(&self.doc);
        let inverse = cmd.apply(&mut self.doc)?;
        let inverse = self.follow_up(&before, inverse);
        if let Some(last) = self.undo.pop() {
            self.undo.push(Command::Batch {
                commands: vec![inverse, last],
            });
        }
        self.revision += 1;
        Ok(())
    }

    /// 커맨드 뒤 따라오는 조정을 같은 Undo 단계에 넣는다:
    /// 인스턴스에서 직접 고친 속성을 재정의로 표시 → 인스턴스를 원본에 맞춤 → 오토 레이아웃.
    fn follow_up(&mut self, before: &crate::components::Snapshot, inverse: Command) -> Command {
        let mut done = vec![inverse];
        for cmd in crate::components::mark_overrides(&self.doc, before) {
            if let Ok(inv) = cmd.apply(&mut self.doc) {
                done.push(inv);
            }
        }
        // 간격 토큰에 연결한 오토 레이아웃 숫자를 토큰 값에 맞춘다
        for cmd in crate::tokens::resolve(&self.doc) {
            if let Ok(inv) = cmd.apply(&mut self.doc) {
                done.push(inv);
            }
        }
        done.extend(crate::components::sync(&mut self.doc));
        let inverse = if done.len() == 1 {
            done.pop().unwrap()
        } else {
            done.reverse();
            Command::Batch { commands: done }
        };
        self.relayout(inverse)
    }

    /// 변경 뒤 오토 레이아웃을 다시 계산해, 바뀐 frame 을 같은 Undo 단계에 넣는다.
    fn relayout(&mut self, inverse: Command) -> Command {
        let frames = crate::layout::relayout(&self.doc);
        if frames.is_empty() {
            return inverse;
        }
        match (Command::SetFrames { frames }).apply(&mut self.doc) {
            Ok(inv) => Command::Batch {
                commands: vec![inv, inverse],
            },
            Err(_) => inverse,
        }
    }

    pub fn undo(&mut self) -> bool {
        self.step(true)
    }

    pub fn redo(&mut self) -> bool {
        self.step(false)
    }

    fn step(&mut self, is_undo: bool) -> bool {
        let (from, to) = if is_undo {
            (&mut self.undo, &mut self.redo)
        } else {
            (&mut self.redo, &mut self.undo)
        };
        let Some(cmd) = from.pop() else { return false };
        match cmd.apply(&mut self.doc) {
            Ok(inv) => {
                to.push(inv);
                self.revision += 1;
                true
            }
            Err(_) => false,
        }
    }

    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }

    pub fn is_dirty(&self) -> bool {
        self.revision != self.saved_revision
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub fn mark_saved(&mut self) {
        self.saved_revision = self.revision;
    }

    /// 비동기 저장처럼 특정 시점(`rev`)의 스냅샷을 저장했을 때 호출한다.
    /// 저장하는 동안 새 편집이 들어왔으면 `is_dirty()` 는 true 로 남는다.
    pub fn mark_saved_revision(&mut self, rev: u64) {
        self.saved_revision = rev;
    }

    /// 문서를 통째로 교체 (파일 열기 등). 히스토리 초기화.
    pub fn replace_doc(&mut self, doc: Presentation) {
        *self = Self::new(doc);
    }

    /// Undo 기록 없이 문서를 바꾼다 (에셋 등록처럼 되돌릴 필요 없는 추가 전용 변경). 저장 필요로 표시.
    pub fn mutate_untracked<R>(&mut self, f: impl FnOnce(&mut Presentation) -> R) -> R {
        self.revision += 1;
        f(&mut self.doc)
    }
}
