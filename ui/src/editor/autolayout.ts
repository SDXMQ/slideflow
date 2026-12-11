import { clone, defaultStyle, type AutoLayout, type Command, type Element, type Frame, type FrameContent, type Id, type LayoutItem, type Slide } from "../model.ts";
import { currentSlide, editor, selectedElements } from "./store.ts";

/**
 * 프론트엔드 모드 오토 레이아웃 (Figma 의 Auto layout). 위치 계산은 코어 layout.rs 가 하고,
 * 여기서는 프레임 트리 읽기와 프레임 만들기·설정 바꾸기 커맨드만 만든다.
 */

export const defaultAutoLayout = (mode: AutoLayout["mode"] = "row"): AutoLayout => ({
  mode,
  gap: 16,
  crossGap: 16,
  padding: [16, 16, 16, 16],
  justify: "start",
  align: "start",
  columns: 2,
});

const emptySlideLike = { id: "", transition: undefined as never, notes: "" } as unknown as Slide;

export type FrameElement = Element & { content: { type: "frame" } & FrameContent };

export const isFrame = (el: Element | undefined): el is FrameElement => el?.content.type === "frame";

/** 슬라이드의 오토 레이아웃 트리 (코어 layout::Tree 와 같은 규칙: 없는 id·자기 자신·이미 다른 프레임의 자식·순환은 뺀다) */
export interface LayoutTree {
  parent: Map<Id, Id>;
  children: Map<Id, Id[]>;
}

/** all: 레이아웃이 꺼진 프레임의 자식도 포함 (옮기기·복사·삭제 때 프레임에 딸린 개체) */
export function layoutTree(slide: Slide | undefined, all = false): LayoutTree {
  const parent = new Map<Id, Id>();
  const children = new Map<Id, Id[]>();
  if (!slide) return { parent, children };
  const ids = new Set(slide.elements.map((e) => e.id));
  for (const el of slide.elements) {
    if (!isFrame(el) || (!all && el.content.layout.mode === "none")) continue;
    const list: Id[] = [];
    for (const c of el.content.children ?? []) {
      if (!ids.has(c) || c === el.id || parent.has(c)) continue;
      let up: Id | undefined = el.id;
      let cycle = false;
      while (up) {
        if (up === c) {
          cycle = true;
          break;
        }
        up = parent.get(up);
      }
      if (cycle) continue;
      parent.set(c, el.id);
      list.push(c);
    }
    children.set(el.id, list);
  }
  return { parent, children };
}

/** 프레임 안의 모든 자손 id (깊이 우선) */
export function descendants(tree: LayoutTree, id: Id): Id[] {
  const out: Id[] = [];
  const walk = (x: Id) => {
    for (const c of tree.children.get(x) ?? []) {
      out.push(c);
      walk(c);
    }
  };
  walk(id);
  return out;
}

/** 캔버스 선택 상자 순서: 부모 바로 뒤에 자식이 오게 (자식 상자가 부모 위에서 눌리도록) */
export function paintOrder(slide: Slide | undefined): Element[] {
  if (!slide) return [];
  const tree = layoutTree(slide, true);
  const byId = new Map(slide.elements.map((e) => [e.id, e]));
  const out: Element[] = [];
  const visit = (el: Element) => {
    out.push(el);
    for (const c of tree.children.get(el.id) ?? []) {
      const ch = byId.get(c);
      if (ch) visit(ch);
    }
  };
  slide.elements.filter((e) => !tree.parent.has(e.id)).forEach(visit);
  return out;
}

/** 선택에 프레임이 있으면 그 자손까지 (복사·삭제용) */
export function withDescendants(slide: Slide | undefined, ids: Id[]): Id[] {
  const tree = layoutTree(slide, true);
  const out = new Set(ids);
  ids.forEach((id) => descendants(tree, id).forEach((d) => out.add(d)));
  return slide ? slide.elements.filter((e) => out.has(e.id)).map((e) => e.id) : [...out];
}

/**
 * 붙여넣기용: 새 id 를 미리 붙이고 프레임의 자식 목록도 새 id 로 바꾼 뒤,
 * 자식이 프레임보다 먼저 들어가게 순서를 정한다 (코어가 슬라이드에 없는 자식은 빼므로).
 */
export function remapForPaste(els: Element[]): Element[] {
  const isMain = (e: Element) => e.web?.component?.type === "main";
  if (!els.some(isFrame) && !els.some(isMain)) return els.map((e) => ({ ...clone(e), id: "" }));
  const stamp = Date.now().toString(36);
  const map = new Map<Id, Id>(els.map((e, i) => [e.id, `p${stamp}${i}`]));
  // 원본 컴포넌트를 붙여넣으면 인스턴스가 된다 (Figma 처럼)
  const fromMain = new Set<Id>();
  const tree = layoutTree({ ...emptySlideLike, elements: els }, true);
  els.filter(isMain).forEach((m) => [m.id, ...descendants(tree, m.id)].forEach((x) => fromMain.add(x)));
  const copies = els.map((e) => {
    const c = clone(e);
    c.id = map.get(e.id)!;
    if (isFrame(c)) c.content.children = (c.content.children ?? []).filter((x) => map.has(x)).map((x) => map.get(x)!);
    if (fromMain.has(e.id)) {
      c.web = { ...c.web, htmlId: "", component: isMain(e) ? { type: "instance", main: e.id } : { type: "part", source: e.id } };
    }
    return c;
  });
  const byId = new Map(copies.map((c) => [c.id, c]));
  const done = new Set<Id>();
  const out: Element[] = [];
  const visit = (c: Element, stack: Set<Id>) => {
    if (done.has(c.id) || stack.has(c.id)) return;
    stack.add(c.id);
    if (isFrame(c)) for (const k of c.content.children ?? []) byId.get(k) && visit(byId.get(k)!, stack);
    done.add(c.id);
    out.push(c);
  };
  copies.forEach((c) => visit(c, new Set()));
  return out;
}

// ---------- 커맨드 ----------

const frameElement = (frame: Frame, layout: AutoLayout, children: Id[] = []): Omit<Element, "id"> => ({
  frame,
  style: defaultStyle(),
  effects: [],
  animations: [],
  content: { type: "frame", layout, children },
});

/** 빈 오토 레이아웃 프레임 넣기 */
export async function insertFrame(mode: AutoLayout["mode"] = "row") {
  const slide = currentSlide();
  if (!slide) return;
  const { width, height } = editor().doc?.meta.size ?? { width: 1920, height: 1080 };
  const el = frameElement({ x: Math.round(width / 2 - 400), y: Math.round(height / 2 - 200), w: 800, h: 400, rotation: 0 }, defaultAutoLayout(mode));
  // 빈 프레임이 보이도록 옅은 배경
  el.style = { ...el.style, fill: { type: "solid", color: "#f1f5f9" }, radius: 8 };
  await insertAndSelect(slide, el);
}

async function insertAndSelect(slide: Slide, el: Omit<Element, "id">, index?: number) {
  const before = new Set(slide.elements.map((e) => e.id));
  const ok = await editor().apply({ type: "insertElement", slideId: slide.id, index, element: { ...el, id: "" } as Element });
  if (!ok) return;
  const added = currentSlide()?.elements.find((e) => !before.has(e.id));
  if (added) editor().setSelection([added.id]);
}

/**
 * 선택한 개체를 오토 레이아웃 프레임으로 묶는다 (Figma Shift+A).
 * 늘어놓는 순서는 화면 위치(가로로 넓으면 왼쪽부터, 아니면 위부터).
 */
export async function wrapInFrame() {
  const slide = currentSlide();
  const sel = selectedElements();
  if (!slide || sel.length === 0) return;
  const tree = layoutTree(slide);
  // 이미 다른 프레임 안에 흐르는 개체는 뺀다 (한 개체는 프레임 하나에만)
  const items = sel.filter((e) => !tree.parent.has(e.id));
  if (!items.length) return;
  const x0 = Math.min(...items.map((e) => e.frame.x));
  const y0 = Math.min(...items.map((e) => e.frame.y));
  const x1 = Math.max(...items.map((e) => e.frame.x + e.frame.w));
  const y1 = Math.max(...items.map((e) => e.frame.y + e.frame.h));
  const row = x1 - x0 >= y1 - y0;
  const ordered = [...items].sort((a, b) => (row ? a.frame.x - b.frame.x : a.frame.y - b.frame.y));
  const pad = 16;
  const layout = { ...defaultAutoLayout(row ? "row" : "column"), padding: [pad, pad, pad, pad] as AutoLayout["padding"] };
  const el = frameElement({ x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2, rotation: 0 }, layout, ordered.map((e) => e.id));
  // 프레임을 가장 아래 자식 자리에 넣어 자식이 위에 그려지게
  const index = Math.min(...items.map((e) => slide.elements.findIndex((x) => x.id === e.id)));
  await insertAndSelect(slide, el, index);
}

/** 프레임을 풀어 자식을 제자리에 남긴다 */
export async function unwrapFrame(id: Id) {
  const el = currentSlide()?.elements.find((e) => e.id === id);
  if (!isFrame(el)) return;
  const kids = el.content.children ?? [];
  await editor().apply({ type: "deleteElement", elementId: id });
  editor().setSelection(kids.filter((k) => currentSlide()?.elements.some((e) => e.id === k)));
}

export async function setFrameContent(el: FrameElement, patch: Partial<FrameContent>) {
  const content = { ...clone(el.content), ...patch };
  return editor().apply({ type: "setContent", elementId: el.id, content });
}

export async function setLayout(el: FrameElement, patch: Partial<AutoLayout>) {
  return setFrameContent(el, { layout: { ...el.content.layout, ...patch } });
}

/** 자식의 너비·높이 방식 (고정·내용에 맞춤·채우기) */
export async function setItemSizing(els: Element[], patch: LayoutItem) {
  const cmds: Command[] = els.map((el) => ({
    type: "setWebProps",
    elementId: el.id,
    web: { ...clone(el.web ?? {}), item: { ...el.web?.item, ...patch } },
  }));
  if (cmds.length) await editor().apply(cmds.length === 1 ? cmds[0] : { type: "batch", commands: cmds });
}

/**
 * 프레임 안 자식을 끌어 놓은 자리로 순서 바꾸기. 놓은 중심점이 어느 형제 앞인지 본다.
 * 반환: 커맨드 (순서가 그대로면 null)
 */
export function reorderCommand(slide: Slide, id: Id, drop: Frame): Command | null {
  const tree = layoutTree(slide);
  const pid = tree.parent.get(id);
  const parent = slide.elements.find((e) => e.id === pid);
  if (!pid || !isFrame(parent)) return null;
  const siblings = (tree.children.get(pid) ?? []).filter((x) => x !== id);
  const byId = new Map(slide.elements.map((e) => [e.id, e.frame]));
  const cx = drop.x + drop.w / 2;
  const cy = drop.y + drop.h / 2;
  const mode = parent.content.layout.mode;
  let at = siblings.length;
  for (let i = 0; i < siblings.length; i++) {
    const f = byId.get(siblings[i])!;
    const fx = f.x + f.w / 2;
    const fy = f.y + f.h / 2;
    const before =
      mode === "column" ? cy < fy : mode === "row" && !parent.content.layout.wrap ? cx < fx : cy < f.y || (cy < f.y + f.h && cx < fx);
    if (before) {
      at = i;
      break;
    }
  }
  const next = [...siblings.slice(0, at), id, ...siblings.slice(at)];
  const old = tree.children.get(pid) ?? [];
  if (next.every((x, i) => x === old[i])) return null;
  // 레이아웃에서 빠진(없는) id 는 원래 목록에서 그대로 버린다
  return { type: "setContent", elementId: pid, content: { ...clone(parent.content), children: next } };
}
