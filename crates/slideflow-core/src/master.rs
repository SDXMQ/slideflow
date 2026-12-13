//! 슬라이드 마스터와 레이아웃.
//!
//! `Presentation::layouts[0]` 이 마스터, 나머지가 레이아웃이다. 둘 다 [`Slide`] 모양이라
//! 요소 편집 명령(SetFrames·SetStyle·InsertElement …)이 그대로 통한다.
//! - 마스터의 개체(로고 등)는 모든 레이아웃·슬라이드 뒤에 그린다 (`hide_master` 면 숨김).
//! - 레이아웃의 개체 틀이 아닌 개체도 그 레이아웃을 쓰는 슬라이드 뒤에 그린다.
//! - 레이아웃의 개체 틀(placeholder)은 슬라이드에 복사돼 들어가고, 레이아웃에서 위치·서식을 바꾸면
//!   슬라이드에서 손대지 않은 개체 틀은 따라 바뀐다 (`follow_layout`).

use crate::model::*;

struct Box {
    kind: PlaceholderKind,
    index: u32,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

const fn b(kind: PlaceholderKind, index: u32, x: f32, y: f32, w: f32, h: f32) -> Box {
    Box { kind, index, x, y, w, h }
}

use PlaceholderKind::{Body, Subtitle, Title};

/// 기본 레이아웃 (이름, 개체 틀, 제목을 가운데 맞출지). 좌표는 슬라이드 크기 비율.
const DEFAULTS: [(&str, &[Box], bool); 6] = [
    (
        "제목 슬라이드",
        &[b(Title, 0, 0.1, 0.3, 0.8, 0.22), b(Subtitle, 0, 0.2, 0.56, 0.6, 0.12)],
        true,
    ),
    (
        "제목 및 내용",
        &[b(Title, 0, 0.06, 0.07, 0.88, 0.15), b(Body, 0, 0.06, 0.26, 0.88, 0.66)],
        true,
    ),
    (
        "구역 머리글",
        &[b(Title, 0, 0.08, 0.38, 0.84, 0.2), b(Subtitle, 0, 0.08, 0.6, 0.84, 0.1)],
        false,
    ),
    (
        "콘텐츠 2개",
        &[
            b(Title, 0, 0.06, 0.07, 0.88, 0.15),
            b(Body, 0, 0.06, 0.26, 0.43, 0.66),
            b(Body, 1, 0.51, 0.26, 0.43, 0.66),
        ],
        true,
    ),
    ("제목만", &[b(Title, 0, 0.06, 0.07, 0.88, 0.15)], true),
    ("빈 화면", &[], true),
];

/// 개체 틀의 안내 문구
pub fn prompt(kind: PlaceholderKind) -> &'static str {
    match kind {
        Title => "제목을 입력하세요",
        Subtitle => "부제목을 입력하세요",
        Body => "텍스트를 입력하세요",
        PlaceholderKind::Picture => "그림",
    }
}

fn placeholder_element(bx: &Box, size: Size, centered: bool) -> Element {
    let (w, h) = (size.width as f32, size.height as f32);
    let body = bx.kind == Body;
    let font = match bx.kind {
        Title => 72.0,
        Subtitle => 40.0,
        _ => 36.0,
    };
    Element {
        id: String::new(),
        frame: Frame {
            x: bx.x * w,
            y: bx.y * h,
            w: bx.w * w,
            h: bx.h * h,
            rotation: 0.0,
        },
        style: Style::default(),
        effects: vec![],
        animations: vec![],
        content: Content::Text(TextContent {
            paragraphs: vec![Paragraph {
                runs: vec![Run {
                    text: prompt(bx.kind).into(),
                    size: Some(font),
                    bold: bx.kind == Title,
                    ..Default::default()
                }],
                align: if centered && !body { TextAlign::Center } else { TextAlign::Left },
                list: body.then_some(ListKind::Bullet),
                ..Default::default()
            }],
            vertical_align: if body { VerticalAlign::Top } else { VerticalAlign::Middle },
            ..Default::default()
        }),
        interactions: vec![],
        start_hidden: false,
        anchor: None,
        placeholder: Some(Placeholder {
            kind: bx.kind,
            index: bx.index,
        }),
        lock_aspect: false,
        locked: false,
        web: WebProps::default(),
        name: None,
        hidden: false,
    }
}

impl Presentation {
    /// 마스터가 없으면 기본 마스터와 레이아웃 6개를 만든다.
    pub fn ensure_master(&mut self) {
        if !self.layouts.is_empty() {
            return;
        }
        let size = self.meta.size;
        let mut master = Slide::new(self.next_id("m"));
        master.name = Some("슬라이드 마스터".into());
        self.layouts.push(master);
        for (name, boxes, centered) in DEFAULTS {
            let mut l = Slide::new(self.next_id("l"));
            l.name = Some(name.into());
            for bx in boxes {
                let mut el = placeholder_element(bx, size, centered);
                el.id = self.next_id("e");
                l.elements.push(el);
            }
            self.layouts.push(l);
        }
    }

    /// 레이아웃을 따르는 새 슬라이드 (id 는 비어 있다: InsertSlide 가 짓는다).
    pub fn slide_from_layout(&self, layout_id: &str) -> Option<Slide> {
        let l = self.layouts.iter().skip(1).find(|l| l.id == layout_id)?;
        let mut s = Slide::new(String::new());
        s.layout = Some(l.id.clone());
        s.elements = l
            .elements
            .iter()
            .filter(|e| e.placeholder.is_some())
            .map(|e| Element {
                id: String::new(),
                ..e.clone()
            })
            .collect();
        Some(s)
    }

    /// 슬라이드에 그 레이아웃을 적용한다: 개체 틀을 레이아웃 자리·서식으로 옮기고, 없는 개체 틀은 더한다.
    /// 개체 틀 표시가 없는 텍스트 상자(예전 문서)는 남은 개체 틀에 순서대로 맞춘다.
    pub fn apply_layout(&mut self, slide_id: &str, layout_id: &str) -> crate::Result<()> {
        let layout = self
            .layouts
            .iter()
            .skip(1)
            .find(|l| l.id == layout_id)
            .cloned()
            .ok_or_else(|| crate::Error::NotFound(layout_id.to_string()))?;
        let si = self
            .slide_index(slide_id)
            .ok_or_else(|| crate::Error::NotFound(slide_id.to_string()))?;
        let holders: Vec<&Element> = layout.elements.iter().filter(|e| e.placeholder.is_some()).collect();
        let mut used = vec![false; self.slides[si].elements.len()];
        let mut pairs: Vec<(usize, &Element)> = vec![];
        let mut missing: Vec<&Element> = vec![];
        for h in &holders {
            let found = self.slides[si]
                .elements
                .iter()
                .enumerate()
                .find(|(i, e)| !used[*i] && e.placeholder == h.placeholder)
                .map(|(i, _)| i);
            match found {
                Some(i) => {
                    used[i] = true;
                    pairs.push((i, h));
                }
                None => missing.push(h),
            }
        }
        // 이어지지 않은 개체 틀: 같은 종류의 다른 번호 → 표시 없는 텍스트 상자 순서
        let mut still = vec![];
        for h in missing {
            let kind = h.placeholder.map(|p| p.kind);
            let els = &self.slides[si].elements;
            let found = els
                .iter()
                .enumerate()
                .find(|(i, e)| !used[*i] && e.placeholder.map(|p| p.kind) == kind)
                .or_else(|| {
                    els.iter()
                        .enumerate()
                        .find(|(i, e)| !used[*i] && e.placeholder.is_none() && matches!(e.content, Content::Text(_)))
                })
                .map(|(i, _)| i);
            match found {
                Some(i) => {
                    used[i] = true;
                    pairs.push((i, h));
                }
                None => still.push(h),
            }
        }
        let slide = &mut self.slides[si];
        for (i, h) in pairs {
            let el = &mut slide.elements[i];
            el.frame = h.frame;
            el.style = h.style.clone();
            el.placeholder = h.placeholder;
        }
        // 레이아웃이 바뀌면 이전 레이아웃의 개체 틀이던 것 중 짝이 없는 것은 일반 개체로 남긴다
        for (i, el) in slide.elements.iter_mut().enumerate() {
            if !used[i] {
                el.placeholder = None;
            }
        }
        slide.layout = Some(layout.id.clone());
        let new: Vec<Element> = still
            .into_iter()
            .map(|h| Element {
                id: String::new(),
                ..h.clone()
            })
            .collect();
        for mut el in new {
            el.id = self.next_id("e");
            self.slides[si].elements.push(el);
        }
        Ok(())
    }
}

/// 레이아웃 요소 `el_id` 가 바뀔 때, 그 레이아웃을 쓰는 슬라이드의 이어진 개체 틀 중
/// `same(슬라이드 요소)` 가 참인 것(= 손대지 않은 것)에 `set` 을 적용한다.
pub(crate) fn follow_layout(doc: &mut Presentation, el_id: &str, same: impl Fn(&Element) -> bool, set: impl Fn(&mut Element)) {
    let Some((layout_id, ph)) = doc
        .layouts
        .iter()
        .skip(1)
        .find_map(|l| l.elements.iter().find(|e| e.id == el_id).map(|e| (l.id.clone(), e.placeholder)))
    else {
        return;
    };
    let Some(ph) = ph else { return };
    for s in doc.slides.iter_mut().filter(|s| s.layout.as_deref() == Some(layout_id.as_str())) {
        for e in s.elements.iter_mut().filter(|e| e.placeholder == Some(ph)) {
            if same(e) {
                set(e);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_master_and_slide_from_layout() {
        let mut doc = Presentation::new("t");
        doc.ensure_master();
        assert_eq!(doc.layouts.len(), 7);
        let two = doc.layouts[4].id.clone();
        let s = doc.slide_from_layout(&two).unwrap();
        assert_eq!(s.elements.len(), 3);
        assert_eq!(s.layout.as_deref(), Some(two.as_str()));
        assert!(s.elements.iter().all(|e| e.id.is_empty() && e.placeholder.is_some()));
        // 두 번 불러도 그대로
        doc.ensure_master();
        assert_eq!(doc.layouts.len(), 7);
    }
}
