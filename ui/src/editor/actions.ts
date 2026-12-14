import { clone, defaultStyle, emptySlide, type Command, type Element, type Frame, type Id, type Paragraph, type Run, type Slide, type TextContent } from "../model.ts";
import { frameOf, framesCommand } from "./breakpoint.ts";
import { markInternalCopy } from "./clipboard.ts";
import { tabOnInsertOrActivate } from "./contextTab.ts";
import { currentSlide, editor, selectedElements } from "./store.ts";
import { activeRichText, updateActiveRuns, updateActiveText } from "../canvas/richText.ts";
import { remapForPaste, withDescendants } from "./autolayout.ts";

/**
 * 여러 탭·단축키가 같이 쓰는 편집 동작. 모두 코어 커맨드 1회(= Undo 1단계)로 커밋한다.
 */

const PASTE_OFFSET = 24;

// ---------- 슬라이드 ----------

/** 현재 슬라이드 뒤에 슬라이드 추가 후 선택. 반환: 새 슬라이드 id */
export async function addSlide(slide: Slide = emptySlide()): Promise<Id | null> {
  const s = editor();
  const doc = s.doc;
  // 마스터 보기에서는 슬라이드를 더하지 않는다 (레이아웃 삽입은 슬라이드 마스터 탭)
  if (!doc || s.view === "master") return null;
  const idx = doc.slides.findIndex((x) => x.id === s.currentSlideId);
  const before = new Set(doc.slides.map((x) => x.id));
  const ok = await s.apply({ type: "insertSlide", index: idx + 1, slide: { ...clone(slide), id: "" } });
  if (!ok) return null;
  const added = editor().doc?.slides.find((x) => !before.has(x.id));
  if (added) editor().selectSlide(added.id);
  return added?.id ?? null;
}

export async function duplicateSlide(id: Id = editor().currentSlideId ?? "") {
  const src = editor().doc?.slides.find((x) => x.id === id);
  if (!src) return;
  editor().selectSlide(id);
  const copy = clone(src);
  copy.elements.forEach((e) => (e.id = ""));
  await addSlide(copy);
}

export async function deleteSlides(ids: Id[]) {
  const doc = editor().doc;
  if (!doc || ids.length === 0) return;
  // 최소 1장은 남긴다
  const targets = ids.slice(0, Math.max(0, doc.slides.length - 1));
  if (targets.length === 0) return;
  await editor().apply(batch(targets.map((slideId) => ({ type: "deleteSlide", slideId }))));
}

export async function moveSlide(id: Id, toIndex: number) {
  await editor().apply({ type: "moveSlide", slideId: id, toIndex });
}

// ---------- 요소 ----------

/** 개체 삽입·더블클릭 시 해당 개체의 편집 리본 탭으로 이동한다 */
export function activateTabForElement(el: Element | undefined) {
  if (!el || editor().view === "master") return;
  const tab = tabOnInsertOrActivate(el.content.type);
  if (tab) editor().setActiveTab(tab);
}

/** 요소를 현재 슬라이드에 넣고 선택. 반환: 새 요소 id */
export async function insertElement(el: Omit<Element, "id"> & { id?: Id }): Promise<Id | null> {
  const s = editor();
  const slide = currentSlide(s);
  if (!slide) return null;
  const before = new Set(slide.elements.map((e) => e.id));
  const ok = await s.apply({ type: "insertElement", slideId: slide.id, element: { ...el, id: "" } as Element });
  if (!ok) return null;
  const added = currentSlide()?.elements.find((e) => !before.has(e.id));
  if (added) {
    editor().setSelection([added.id]);
    activateTabForElement(added);
  }
  return added?.id ?? null;
}

export function newElement(content: Element["content"], frame: Partial<Frame> = {}): Omit<Element, "id"> {
  return {
    frame: { x: 660, y: 390, w: 600, h: 300, rotation: 0, ...frame },
    style: defaultStyle(),
    effects: [],
    animations: [],
    content,
  };
}

export function textContent(text: string, run: Partial<Run> = {}, para: Partial<Paragraph> = {}): TextContent {
  return {
    paragraphs: text.split("\n").map((line) => ({ runs: [{ text: line, ...run }], align: "left", ...para })),
    verticalAlign: "top",
  };
}

export async function deleteSelection() {
  // 프레임을 지우면 안에 든 개체도 함께 지운다
  const ids = withDescendants(currentSlide(), editor().selection);
  if (ids.length === 0) return;
  await editor().apply(batch(ids.map((elementId) => ({ type: "deleteElement", elementId }))));
  editor().setSelection([]);
}

export function copySelection() {
  const slide = currentSlide();
  const ids = new Set(withDescendants(slide, editor().selection));
  const els = slide ? slide.elements.filter((e) => ids.has(e.id)) : selectedElements();
  if (els.length) {
    editor().setClipboard(clone(els));
    markInternalCopy();
  }
}

export async function cutSelection() {
  copySelection();
  await deleteSelection();
}

/** 클립보드 요소를 현재 슬라이드에 붙여넣기 (같은 슬라이드면 약간 비켜서) */
export async function paste(els: Element[] = editor().clipboard) {
  const slide = currentSlide();
  if (!slide || els.length === 0) return;
  const before = new Set(slide.elements.map((e) => e.id));
  const sameSlide = els.some((e) => before.has(e.id));
  const cmds: Command[] = remapForPaste(els).map((c) => {
    if (sameSlide) {
      c.frame.x += PASTE_OFFSET;
      c.frame.y += PASTE_OFFSET;
    }
    return { type: "insertElement", slideId: slide.id, element: c };
  });
  if (!(await editor().apply(batch(cmds)))) return;
  const added = currentSlide()?.elements.filter((e) => !before.has(e.id)).map((e) => e.id) ?? [];
  editor().setSelection(added);
  // 연속 붙여넣기 시 계속 비켜 가도록 클립보드도 옮긴다
  if (sameSlide) editor().setClipboard(els.map((e) => ({ ...clone(e), frame: { ...e.frame, x: e.frame.x + PASTE_OFFSET, y: e.frame.y + PASTE_OFFSET } })));
}

export async function duplicateSelection() {
  const els = selectedElements();
  if (els.length) await paste(clone(els));
}

// 방향키를 누르고 있으면 앞 명령이 반영되기 전에 다음 키가 온다. 화면의 옛 위치가 아니라
// 마지막으로 보낸 위치에서 이어서 옮겨, 이동이 빠지거나 되돌아가지 않게 한다.
const nudgeBase = new Map<Id, Frame>();
let nudgesInFlight = 0;

export async function nudgeSelection(dx: number, dy: number) {
  // 잠긴 개체는 방향키로도 움직이지 않는다
  const els = selectedElements().filter((e) => !e.locked);
  if (!els.length) return;
  const frames = els.map((e): [Id, Frame] => {
    const f = nudgeBase.get(e.id) ?? frameOf(e);
    const next = { ...f, x: f.x + dx, y: f.y + dy };
    nudgeBase.set(e.id, next);
    return [e.id, next];
  });
  nudgesInFlight++;
  try {
    await editor().apply(framesCommand(frames));
  } finally {
    if (--nudgesInFlight === 0) nudgeBase.clear();
  }
}

export function selectAll() {
  const slide = currentSlide();
  if (slide) editor().setSelection(slide.elements.filter((e) => !e.hidden).map((e) => e.id));
}

/** 선택 요소 각각에 fn을 적용해 만든 커맨드를 한 번에 커밋 */
export async function applyToSelection(fn: (el: Element) => Command | null) {
  const cmds = selectedElements().map(fn).filter((c): c is Command => c !== null);
  if (cmds.length) await editor().apply(batch(cmds));
}

/** 선택된 텍스트 요소의 모든 런/문단을 수정 (홈 탭 글꼴·단락 서식) */
export async function updateSelectedText(edit: (t: TextContent) => void) {
  if (updateActiveText(edit)) return;
  // 앞서 보낸 명령(방금 끝낸 텍스트 편집의 커밋, 글꼴 적용 등)이 반영된 문서에서 고친다.
  // 바로 읽으면 반영 전 내용을 복사해 덮어써서 방금 바꾼 글꼴이 되돌아간다.
  await editor().whenIdle();
  await applyToSelection((el) => {
    if (el.content.type !== "text") return null;
    const { type: _t, ...rest } = el.content;
    const content = clone(rest) as TextContent;
    edit(content);
    return { type: "setTextContent", elementId: el.id, content };
  });
}

export const updateSelectedRuns = async (fn: (r: Run) => void) => {
  // 텍스트 편집 중이면 Tiptap 선택 영역에만
  if (updateActiveRuns(fn)) return;
  await updateSelectedText((t) => t.paragraphs.forEach((p) => p.runs.forEach(fn)));
};

/** 선택 텍스트의 굵게/기울임/밑줄 토글 (모두 켜져 있으면 끄고, 아니면 켠다) */
export async function toggleRunMark(key: "bold" | "italic" | "underline" | "strike") {
  const rt = activeRichText();
  if (rt) {
    rt.editor.chain().focus().toggleMark(key).run();
    return;
  }
  const texts = selectedElements().filter((e) => e.content.type === "text");
  if (!texts.length) return;
  const allOn = texts.every((e) => e.content.type === "text" && e.content.paragraphs.every((p) => p.runs.every((r) => !!r[key])));
  await updateSelectedRuns((r) => {
    if (allOn) delete r[key];
    else r[key] = true;
  });
}

export function batch(commands: Command[]): Command {
  return commands.length === 1 ? commands[0] : { type: "batch", commands };
}

// ---------- 그룹 ----------

/** 지금 슬라이드에 남아 있는 요소만 남긴 그룹 (요소를 지우면 그룹이 줄거나 사라진다) */
export function liveGroups(slide: Slide | undefined): Id[][] {
  if (!slide) return [];
  const live = new Set(slide.elements.map((e) => e.id));
  return (slide.groups ?? []).map((g) => g.filter((id) => live.has(id))).filter((g) => g.length >= 2);
}

/** 선택을 그룹 단위로 넓힌다 */
export function expandToGroups(slide: Slide | undefined, ids: Id[]): Id[] {
  const out = new Set(ids);
  for (const g of liveGroups(slide)) if (g.some((id) => out.has(id))) g.forEach((id) => out.add(id));
  return [...out];
}

/** 선택한 요소(와 그 그룹)를 하나의 그룹으로 (Ctrl+G) */
export async function groupSelection() {
  const slide = currentSlide();
  const sel = expandToGroups(slide, editor().selection);
  if (!slide || sel.length < 2) return;
  const set = new Set(sel);
  const groups = [...liveGroups(slide).filter((g) => !g.some((id) => set.has(id))), sel];
  await editor().apply({ type: "setSlideGroups", slideId: slide.id, groups });
}

/** 선택한 요소가 속한 그룹을 푼다 (Ctrl+Shift+G) */
export async function ungroupSelection() {
  const slide = currentSlide();
  if (!slide) return;
  const set = new Set(editor().selection);
  const live = liveGroups(slide);
  const groups = live.filter((g) => !g.some((id) => set.has(id)));
  if (groups.length === live.length && live.length === (slide.groups ?? []).length) return;
  await editor().apply({ type: "setSlideGroups", slideId: slide.id, groups });
}

/** 선택 요소가 그룹에 들어 있는지 */
export function selectionHasGroup(): boolean {
  const set = new Set(editor().selection);
  return liveGroups(currentSlide()).some((g) => g.some((id) => set.has(id)));
}
