//! 편집 커맨드와 Undo/Redo.
//!
//! 모든 문서 변경은 [`Command`] 로 표현한다. `apply` 는 변경을 적용하고
//! 그 변경을 되돌리는 역(inverse) 커맨드를 돌려준다. [`Editor`] 는 역 커맨드를
//! 스택에 쌓아 Undo/Redo 를 구현한다.
//!
//! UI 경계 규칙 (DESIGN §3): 드래그·슬라이더 같은 고빈도 조작은 프런트에서
//! 임시 상태로 처리하고, 조작이 끝날 때 커맨드를 1회만 보낸다.

use serde::{Deserialize, Serialize};

use crate::model::{Animation, Background, Effect, Element, Footer, Frame, Id, Presentation, Slide, Style, TextContent, Transition};
use crate::{Error, Result};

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
    /// 슬라이드 상시(앰비언트) 배경 효과 설정 (None 이면 제거).
    SetSlideAmbient {
        slide_id: Id,
        ambient: Option<crate::model::AmbientEffect>,
    },
}

impl Command {
    /// 커맨드를 적용하고 역 커맨드를 반환. 실패하면 문서는 변경되지 않는다.
    pub fn apply(self, doc: &mut Presentation) -> Result<Command> {
        use Command::*;
        Ok(match self {
            InsertSlide { index, mut slide } => {
                if slide.id.is_empty() {
                    slide.id = doc.next_id("s");
                } else if doc.slide(&slide.id).is_some() {
                    return Err(Error::Invalid(format!("슬라이드 id 중복: {}", slide.id)));
                }
                for el in &mut slide.elements {
                    if el.id.is_empty() || doc.element(&el.id).is_some() {
                        el.id = doc.next_id("e");
                    }
                }
                let index = index.unwrap_or(doc.slides.len()).min(doc.slides.len());
                let slide_id = slide.id.clone();
                doc.slides.insert(index, slide);
                DeleteSlide { slide_id }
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
                if element.id.is_empty() {
                    element.id = doc.next_id("e");
                } else if doc.element(&element.id).is_some() {
                    return Err(Error::Invalid(format!("요소 id 중복: {}", element.id)));
                }
                let s = slide_mut(doc, &slide_id)?;
                let index = index.unwrap_or(s.elements.len()).min(s.elements.len());
                let element_id = element.id.clone();
                s.elements.insert(index, element);
                DeleteElement { element_id }
            }
            DeleteElement { element_id } => {
                let (si, ei) = locate(doc, &element_id)?;
                let slide = &mut doc.slides[si];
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
                    old.push((id, std::mem::replace(&mut el.frame, f)));
                }
                SetFrames { frames: old }
            }
            SetZIndex { element_id, index } => {
                let (si, ei) = locate(doc, &element_id)?;
                let els = &mut doc.slides[si].elements;
                let to = index.min(els.len() - 1);
                let el = els.remove(ei);
                els.insert(to, el);
                SetZIndex { element_id, index: ei }
            }
            SetStyle { element_id, style } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.style, style);
                SetStyle { element_id, style: old }
            }
            SetEffects { element_id, effects } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.effects, effects);
                SetEffects { element_id, effects: old }
            }
            SetAnimations { element_id, animations } => {
                let el = element_mut(doc, &element_id)?;
                let old = std::mem::replace(&mut el.animations, animations);
                SetAnimations {
                    element_id,
                    animations: old,
                }
            }
            SetTextContent { element_id, content } => {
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
            SetSlideAmbient { slide_id, ambient } => {
                let s = slide_mut(doc, &slide_id)?;
                let old = std::mem::replace(&mut s.ambient, ambient);
                SetSlideAmbient { slide_id, ambient: old }
            }
        })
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

    pub fn new(doc: Presentation) -> Self {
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
        let inverse = cmd.apply(&mut self.doc)?;
        self.undo.push(inverse);
        if self.undo.len() > self.limit {
            self.undo.remove(0);
        }
        self.redo.clear();
        self.revision += 1;
        Ok(())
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

    pub fn mark_saved(&mut self) {
        self.saved_revision = self.revision;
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
