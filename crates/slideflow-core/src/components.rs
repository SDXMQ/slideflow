//! 재사용 컴포넌트 (Figma 의 Component / Instance).
//!
//! - 원본: 맨 위 요소에 `ComponentRef::Main`. 프레임이면 그 안의 개체(자식·손자…)가 부품이다.
//! - 인스턴스: 맨 위 요소에 `Instance { main }`, 안의 부품마다 `Part { source }` (원본 쪽 같은 부품).
//! - 원본을 고치면 [`sync`] 가 인스턴스를 맞춘다. 인스턴스에서 직접 고친 속성은
//!   `overrides` 에 남아 원본을 따르지 않는다 ([`mark_overrides`], Editor 가 커맨드마다 부른다).
//! - 맞추기도 보통 커맨드로 적용하므로 Undo 한 번에 같이 되돌아간다.

use std::collections::{HashMap, HashSet};

use crate::command::Command;
use crate::model::{ComponentRef, Content, Element, Frame, Id, Override, Presentation, SizeMode, Slide};

/// 인스턴스 하나가 가질 수 있는 부품 수
pub const MAX_PARTS: usize = 500;
/// 컴포넌트 이름 최대 길이 (글자)
pub const NAME_MAX: usize = 64;

/// 요소와 그 안의 개체를 위에서부터 (프레임 자식 목록을 따라, 레이아웃 꺼짐 여부와 상관없이).
/// 반환: 슬라이드 elements 인덱스, 맨 앞이 root.
pub fn subtree(slide: &Slide, root: &str) -> Vec<usize> {
    let index: HashMap<&str, usize> = slide.elements.iter().enumerate().map(|(i, e)| (e.id.as_str(), i)).collect();
    let Some(&ri) = index.get(root) else { return vec![] };
    let mut out = vec![];
    let mut seen = HashSet::new();
    let mut stack = vec![ri];
    while let Some(i) = stack.pop() {
        if !seen.insert(i) || out.len() > MAX_PARTS {
            continue;
        }
        out.push(i);
        if let Content::Frame(fc) = &slide.elements[i].content {
            for c in fc.children.iter().rev() {
                if let Some(&ci) = index.get(c.as_str()) {
                    stack.push(ci);
                }
            }
        }
    }
    out
}

fn is_instance(el: &Element) -> bool {
    matches!(el.web.component, Some(ComponentRef::Instance { .. }))
}

/// 인스턴스의 맨 위 요소와 부품 id (인스턴스가 아니면 빈 목록)
pub fn instance_nodes(doc: &Presentation, root: &str) -> Vec<Id> {
    let Some((si, ei)) = doc.locate_element(root) else { return vec![] };
    let slide = doc.slide_at(si);
    if !is_instance(&slide.elements[ei]) {
        return vec![];
    }
    subtree(slide, root)
        .into_iter()
        .filter(|&i| i == ei || matches!(slide.elements[i].web.component, Some(ComponentRef::Part { .. })))
        .map(|i| slide.elements[i].id.clone())
        .collect()
}

/// 이름 다듬기·재정의 정리. 잘못된 값이면 오류.
pub fn validate(element_id: &str, mut c: ComponentRef) -> crate::Result<ComponentRef> {
    use crate::Error;
    match &mut c {
        ComponentRef::Main { name } => {
            *name = name.trim().to_string();
            if name.is_empty() {
                return Err(Error::Invalid("컴포넌트 이름을 적어 주세요".into()));
            }
            if name.chars().count() > NAME_MAX {
                return Err(Error::Invalid(format!("컴포넌트 이름은 {NAME_MAX}자까지 쓸 수 있어요")));
            }
        }
        ComponentRef::Instance { main, overrides } | ComponentRef::Part { source: main, overrides } => {
            if main == element_id || main.is_empty() {
                return Err(Error::Invalid("인스턴스의 원본이 잘못됐어요".into()));
            }
            overrides.sort();
            overrides.dedup();
        }
    }
    Ok(c)
}

/// 인스턴스 맨 위 요소를 원본에서 만든다 (부품은 다음 [`sync`] 가 넣는다).
pub fn new_instance(main: &Element, id: Id, x: f32, y: f32) -> Element {
    let mut el = main.clone();
    el.id = id;
    el.frame.x = x;
    el.frame.y = y;
    el.web.html_id.clear();
    el.web.responsive.clear();
    el.web.component = Some(ComponentRef::Instance {
        main: main.id.clone(),
        overrides: vec![],
    });
    el.interactions.clear();
    el.placeholder = None;
    if let Content::Frame(fc) = &mut el.content {
        fc.children.clear();
    }
    el
}

// ---------- 재정의 감지 ----------

/// 인스턴스 요소의 비교용 사본 (Editor 가 커맨드 앞뒤로 찍어 무엇을 직접 고쳤는지 본다)
#[derive(Debug, Clone, PartialEq)]
struct Snap {
    style: crate::model::Style,
    effects: Vec<crate::model::Effect>,
    content: Content,
    web: (Vec<String>, String, crate::model::LayoutItem),
    size: (f32, f32),
    /// 인스턴스 맨 위 요소 기준 위치 (맨 위 요소 자신은 0,0) 와 회전
    pos: (f32, f32, f32),
    /// 슬라이드 기준 위치 (맨 위 요소만 옮긴 경우를 가려낸다)
    abs: (f32, f32, f32),
}

#[derive(Debug, Default)]
pub struct Snapshot(HashMap<Id, Snap>);

fn snap(el: &Element, root: &Frame, is_root: bool) -> Snap {
    let mut content = el.content.clone();
    if let Content::Frame(fc) = &mut content {
        // 자식 순서·목록은 원본을 따라 다시 짠다 (재정의 대상 아님)
        fc.children.clear();
    }
    Snap {
        style: el.style.clone(),
        effects: el.effects.clone(),
        content,
        web: (el.web.classes.clone(), el.web.css.clone(), el.web.item),
        size: (el.frame.w, el.frame.h),
        pos: if is_root {
            (0.0, 0.0, 0.0)
        } else {
            (el.frame.x - root.x, el.frame.y - root.y, el.frame.rotation)
        },
        abs: (el.frame.x, el.frame.y, el.frame.rotation),
    }
}

/// 모든 인스턴스 요소를 찍어 둔다
pub fn snapshot(doc: &Presentation) -> Snapshot {
    let mut out = HashMap::new();
    for slide in doc.all_slides() {
        for root in slide.elements.iter().filter(|e| is_instance(e)) {
            for i in subtree(slide, &root.id) {
                let el = &slide.elements[i];
                let is_root = el.id == root.id;
                if is_root || matches!(el.web.component, Some(ComponentRef::Part { .. })) {
                    out.entry(el.id.clone()).or_insert_with(|| snap(el, &root.frame, is_root));
                }
            }
        }
    }
    Snapshot(out)
}

/// 커맨드 앞뒤 사본을 비교해, 인스턴스에서 직접 바꾼 속성을 재정의로 표시하는 커맨드들
pub fn mark_overrides(doc: &Presentation, before: &Snapshot) -> Vec<Command> {
    if before.0.is_empty() {
        return vec![];
    }
    let after = snapshot(doc);
    let flow = flow_children(doc);
    let mut cmds = vec![];
    for (id, b) in &before.0 {
        let Some(a) = after.0.get(id) else { continue };
        if a == b {
            continue;
        }
        let Some(el) = doc.element(id) else { continue };
        let Some(comp) = el.web.component.clone() else { continue };
        let mut add = vec![];
        if a.style != b.style {
            add.push(Override::Style);
        }
        if a.effects != b.effects {
            add.push(Override::Effects);
        }
        if a.content != b.content {
            add.push(Override::Content);
        }
        if a.web != b.web {
            add.push(Override::Web);
        }
        if a.size != b.size {
            add.push(Override::Size);
        }
        // 부품을 따로 옮겼을 때만 (인스턴스째 옮기거나 맨 위 요소만 옮긴 건 아님)
        if a.pos != b.pos && a.abs != b.abs && !flow.contains(id.as_str()) {
            add.push(Override::Position);
        }
        let mut next = comp.clone();
        if let Some(list) = next.overrides_mut() {
            list.extend(add);
            list.sort();
            list.dedup();
        }
        if next != comp {
            cmds.push(Command::SetComponent {
                element_id: id.clone(),
                component: Some(next),
            });
        }
    }
    cmds
}

/// 오토 레이아웃이 놓는 자식 id (위치를 원본에서 가져오지 않는다)
fn flow_children(doc: &Presentation) -> HashSet<String> {
    let mut out = HashSet::new();
    for slide in doc.all_slides() {
        let tree = crate::layout::Tree::new(slide);
        for (i, e) in slide.elements.iter().enumerate() {
            if tree.is_flow_child(i) {
                out.insert(e.id.clone());
            }
        }
    }
    out
}

// ---------- 원본 따라 맞추기 ----------

/// 모든 인스턴스를 원본에 맞춘다. 적용한 커맨드의 역커맨드를 적용 순서대로 돌려준다.
/// 중첩 인스턴스(원본 안의 인스턴스)를 위해 바뀐 게 없을 때까지 몇 번 돈다.
pub fn sync(doc: &mut Presentation) -> Vec<Command> {
    let mut inverses = vec![];
    for _ in 0..4 {
        let before = inverses.len();
        let roots: Vec<Id> = doc
            .all_slides()
            .flat_map(|s| s.elements.iter())
            .filter(|e| is_instance(e))
            .map(|e| e.id.clone())
            .collect();
        for root in roots {
            sync_instance(doc, &root, &mut inverses);
        }
        if inverses.len() == before {
            break;
        }
    }
    inverses
}

fn run(doc: &mut Presentation, cmd: Command, inverses: &mut Vec<Command>) -> bool {
    match cmd.apply(doc) {
        Ok(inv) => {
            inverses.push(inv);
            true
        }
        Err(_) => false,
    }
}

fn sync_instance(doc: &mut Presentation, root_id: &str, inverses: &mut Vec<Command>) {
    let Some((si, _)) = doc.locate_element(root_id) else { return };
    let Some(ComponentRef::Instance { main, .. }) = doc.element(root_id).and_then(|e| e.web.component.clone()) else {
        return;
    };
    let Some((msi, _)) = doc.locate_element(&main) else { return };

    // 인스턴스 쪽: 맨 위 + 부품 (source → id, 처음 것만)
    let slide = doc.slide_at(si);
    let inst: Vec<usize> = subtree(slide, root_id);
    let inst_ids: HashSet<Id> = inst.iter().map(|&i| slide.elements[i].id.clone()).collect();
    let mut part_of: HashMap<Id, Id> = HashMap::new();
    let mut orphans: Vec<Id> = vec![];
    for &i in &inst[1..] {
        let el = &slide.elements[i];
        match &el.web.component {
            Some(ComponentRef::Part { source, .. }) => {
                if part_of.contains_key(source) {
                    orphans.push(el.id.clone());
                } else {
                    part_of.insert(source.clone(), el.id.clone());
                }
            }
            // 인스턴스 안에 사용자가 넣은 다른 개체는 건드리지 않는다
            _ => {}
        }
    }

    // 원본 쪽 (인스턴스 자신이 원본 안에 있으면 그 부분은 뺀다: 자기 자신을 품는 순환 방지)
    let mslide = doc.slide_at(msi);
    let master: Vec<Element> = subtree(mslide, &main)
        .into_iter()
        .map(|i| mslide.elements[i].clone())
        .filter(|e| !inst_ids.contains(&e.id))
        .take(MAX_PARTS)
        .collect();
    if master.is_empty() {
        return;
    }
    let master_ids: HashSet<&str> = master.iter().map(|e| e.id.as_str()).collect();
    for (src, id) in &part_of {
        if !master_ids.contains(src.as_str()) {
            orphans.push(id.clone());
        }
    }
    part_of.retain(|src, _| master_ids.contains(src.as_str()));

    let mroot = master[0].frame;
    let Some(root_frame) = doc.element(root_id).map(|e| e.frame) else {
        return;
    };
    let slide_id = doc.slide_at(si).id.clone();

    // 1) 없는 부품 만들기 (맨 위 요소 뒤, 인스턴스의 가장 위 개체 다음에)
    for m in &master[1..] {
        if part_of.contains_key(&m.id) {
            continue;
        }
        let slide = doc.slide_at(si);
        let index = slide
            .elements
            .iter()
            .enumerate()
            .filter(|(_, e)| e.id == root_id || part_of.values().any(|p| *p == e.id))
            .map(|(i, _)| i + 1)
            .max();
        let mut el = m.clone();
        el.id = doc.next_id("e");
        el.web.html_id.clear();
        el.web.responsive.clear();
        el.web.component = Some(ComponentRef::Part {
            source: m.id.clone(),
            overrides: vec![],
        });
        el.interactions.clear();
        el.placeholder = None;
        el.frame.x = root_frame.x + (m.frame.x - mroot.x);
        el.frame.y = root_frame.y + (m.frame.y - mroot.y);
        if let Content::Frame(fc) = &mut el.content {
            fc.children.clear();
        }
        let id = el.id.clone();
        if run(
            doc,
            Command::InsertElement {
                slide_id: slide_id.clone(),
                index,
                element: el,
            },
            inverses,
        ) {
            part_of.insert(m.id.clone(), id);
        }
    }

    // 2) 원본 값 따라가기 (재정의한 속성은 그대로). 오토 레이아웃이 정하는 위치·크기는 건드리지 않는다.
    let flow = flow_children(doc);
    let mut frames: Vec<(Id, Frame)> = vec![];
    for m in &master {
        let is_root = m.id == main;
        let id = if is_root {
            root_id.to_string()
        } else {
            part_of.get(&m.id).cloned().unwrap_or_default()
        };
        let Some(cur) = doc.element(&id).cloned() else { continue };
        let ov = cur.web.component.as_ref().map(|c| c.overrides().to_vec()).unwrap_or_default();
        let keep = |o: Override| ov.contains(&o);

        if !keep(Override::Style) && cur.style != m.style {
            run(
                doc,
                Command::SetStyle {
                    element_id: id.clone(),
                    style: m.style.clone(),
                },
                inverses,
            );
        }
        if !keep(Override::Effects) && cur.effects != m.effects {
            run(
                doc,
                Command::SetEffects {
                    element_id: id.clone(),
                    effects: m.effects.clone(),
                },
                inverses,
            );
        }
        let mut content = if keep(Override::Content) {
            cur.content.clone()
        } else {
            m.content.clone()
        };
        if let (Content::Frame(fc), Content::Frame(mfc)) = (&mut content, &m.content) {
            fc.children = mfc.children.iter().filter_map(|c| part_of.get(c).cloned()).collect();
        }
        if content != cur.content {
            run(
                doc,
                Command::SetContent {
                    element_id: id.clone(),
                    content,
                },
                inverses,
            );
        }
        if !keep(Override::Web) {
            let mut web = cur.web.clone();
            web.classes = m.web.classes.clone();
            web.css = m.web.css.clone();
            web.item = m.web.item;
            if web != cur.web {
                run(
                    doc,
                    Command::SetWebProps {
                        element_id: id.clone(),
                        web,
                    },
                    inverses,
                );
            }
        }
        let mut f = cur.frame;
        let item = doc.element(&id).map(|e| e.web.item).unwrap_or_default();
        if !keep(Override::Size) {
            if item.width == SizeMode::Fixed {
                f.w = m.frame.w;
            }
            if item.height == SizeMode::Fixed {
                f.h = m.frame.h;
            }
        }
        if !is_root && !keep(Override::Position) && !flow.contains(&id) {
            f.x = root_frame.x + (m.frame.x - mroot.x);
            f.y = root_frame.y + (m.frame.y - mroot.y);
            f.rotation = m.frame.rotation;
        }
        if f != cur.frame {
            frames.push((id, f));
        }
    }
    if !frames.is_empty() {
        run(doc, Command::SetFrames { frames }, inverses);
    }

    // 3) 원본에서 없어진 부품 지우기
    for id in orphans {
        if doc.element(&id).is_some() {
            run(doc, Command::DeleteElement { element_id: id }, inverses);
        }
    }
}
