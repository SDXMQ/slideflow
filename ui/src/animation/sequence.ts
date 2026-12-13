import { LogIn, LogOut, Move, Star, type LucideIcon } from "lucide-react";
import { create } from "zustand";
import { batch } from "../editor/actions.ts";
import { customElementName } from "../editor/elementName.ts";
import { currentSlide, editor, selectedElements, useEditor } from "../editor/store.ts";
import { clone, type AnimPreset, type AnimTrigger, type Animation, type Command, type Element, type Id, type Slide } from "../model.ts";
import { shapeName } from "../shapes/catalog.ts";

/**
 * 슬라이드 애니메이션 순서 모델 (애니메이션 탭·애니메이션 창 공용).
 *
 * 요소마다 `animations[]` 를 갖고, 슬라이드 안 재생 순서는 각 애니메이션의 `order` 키로 정한다.
 * 정렬 키 = (order, 요소 z 순서, 요소 안 인덱스) — 코어 export/html.rs `anim_sequence` 와 같다.
 * 순서를 바꿀 때는 슬라이드의 모든 애니메이션 order 를 0..n 으로 다시 매기고,
 * 바뀐 요소마다 setAnimations 를 Batch 1개(= Undo 1단계)로 커밋한다.
 */

export type AnimKind = "entrance" | "emphasis" | "exit" | "move";

export interface PresetInfo {
  preset: AnimPreset;
  label: string;
  kind: AnimKind;
  /** slide-in/out 계열은 효과 옵션에서 방향을 고른다 */
  family?: "slide-in" | "slide-out";
  /** 효과 옵션에서 고르는 값: 색(채우기·글꼴 색) / 정도(투명) */
  option?: "color" | "amount";
}

export const PRESETS: PresetInfo[] = [
  { preset: "fade-in", label: "페이드", kind: "entrance" },
  { preset: "slide-in-up", label: "날아오기", kind: "entrance", family: "slide-in" },
  { preset: "slide-in-left", label: "왼쪽에서", kind: "entrance", family: "slide-in" },
  { preset: "slide-in-right", label: "오른쪽에서", kind: "entrance", family: "slide-in" },
  { preset: "slide-in-down", label: "위에서", kind: "entrance", family: "slide-in" },
  { preset: "zoom-in", label: "확대", kind: "entrance" },
  { preset: "blur-in", label: "흐림 해제", kind: "entrance" },
  { preset: "typewriter", label: "타자기", kind: "entrance" },
  { preset: "pulse", label: "펄스", kind: "emphasis" },
  { preset: "shake", label: "흔들기", kind: "emphasis" },
  { preset: "glow", label: "빛나기", kind: "emphasis" },
  { preset: "spin", label: "회전", kind: "emphasis" },
  { preset: "grow", label: "커지기", kind: "emphasis" },
  { preset: "wave", label: "물결", kind: "emphasis" },
  { preset: "fill-color", label: "채우기 색", kind: "emphasis", option: "color" },
  { preset: "font-color", label: "글꼴 색", kind: "emphasis", option: "color" },
  { preset: "transparency", label: "투명", kind: "emphasis", option: "amount" },
  { preset: "underline", label: "밑줄 긋기", kind: "emphasis" },
  { preset: "line-color", label: "선 색", kind: "emphasis", option: "color" },
  { preset: "object-color", label: "개체 색", kind: "emphasis", option: "color" },
  { preset: "complementary-color", label: "보색", kind: "emphasis" },
  { preset: "brush-color", label: "세필하기", kind: "emphasis", option: "color" },
  { preset: "bold-reveal", label: "굵게 나타내기", kind: "emphasis" },
  { preset: "fade-out", label: "페이드", kind: "exit" },
  { preset: "slide-out-down", label: "날아가기", kind: "exit", family: "slide-out" },
  { preset: "slide-out-left", label: "왼쪽으로", kind: "exit", family: "slide-out" },
  { preset: "slide-out-right", label: "오른쪽으로", kind: "exit", family: "slide-out" },
  { preset: "slide-out-up", label: "아래로", kind: "exit", family: "slide-out" },
  { preset: "zoom-out", label: "축소", kind: "exit" },
  { preset: "blur-out", label: "흐리게", kind: "exit" },
];

export const KIND_LABEL: Record<AnimKind, string> = { entrance: "나타내기", emphasis: "강조", exit: "끝내기", move: "움직이기" };
export const KIND_ICON: Record<AnimKind, LucideIcon> = { entrance: LogIn, emphasis: Star, exit: LogOut, move: Move };
/** 녹화·직접 편집으로 만드는 움직임 (갤러리에는 없다) */
export const MOVE_INFO: PresetInfo = { preset: "move-to", label: "움직이기", kind: "move" };

export const TRIGGERS: { value: AnimTrigger; label: string }[] = [
  { value: "on-click", label: "클릭할 때" },
  { value: "with-previous", label: "이전 효과와 함께" },
  { value: "after-previous", label: "이전 효과 다음에" },
];

export const presetInfo = (p: AnimPreset) => (p === "move-to" ? MOVE_INFO : (PRESETS.find((x) => x.preset === p) ?? PRESETS[0]));

const DEFAULT_MS: Record<AnimKind, number> = { entrance: 600, emphasis: 800, exit: 500, move: 800 };

export function newAnimation(preset: AnimPreset, order: number, trigger: AnimTrigger = "on-click"): Animation {
  return { preset, trigger, delayMs: 0, durationMs: DEFAULT_MS[presetInfo(preset).kind], easing: "ease-out", order };
}

/** 애니메이션 하나를 가리키는 참조 (요소 id + 요소 안 인덱스) */
export interface AnimRef {
  elementId: Id;
  index: number;
}

export interface SeqItem extends AnimRef {
  anim: Animation;
  element: Element;
  /** 0부터: 클릭 단계 번호 (첫 on-click 전의 자동 재생은 0) */
  step: number;
}

/** 슬라이드의 모든 애니메이션을 재생 순서대로 */
export function slideSequence(slide: Slide | undefined): SeqItem[] {
  if (!slide) return [];
  const items = slide.elements.flatMap((element, ei) =>
    element.animations.map((anim, index) => ({ elementId: element.id, index, anim, element, ei, step: 0 })),
  );
  items.sort((a, b) => a.anim.order - b.anim.order || a.ei - b.ei || a.index - b.index);
  let step = 0;
  items.forEach((it) => {
    if (it.anim.trigger === "on-click") step += 1;
    it.step = step;
    // 단락별 + 클릭할 때: 런타임은 둘째 단락부터 클릭 한 번씩 더 쓴다
    if (it.anim.trigger === "on-click" && it.anim.sequence === "by-paragraph") step += Math.max(0, paragraphCount(it.element) - 1);
  });
  return items.map(({ ei: _ei, ...rest }) => rest);
}

/** 글자가 있는 단락 수 (런타임 paragraphs() 와 같은 기준: 빈 단락은 건너뜀) */
export function paragraphCount(el: Element): number {
  if (el.content.type !== "text") return 0;
  return el.content.paragraphs.filter((p) => p.runs.some((r) => r.text.trim() !== "")).length;
}

const sameRef = (a: AnimRef | null | undefined, b: AnimRef) => !!a && a.elementId === b.elementId && a.index === b.index;

/**
 * 순서 목록(새 순서)을 커밋. 각 항목의 order = 위치, 요소별 배열도 그 순서로 정렬한다.
 * 반환: 이전 참조 → 새 참조 변환 함수 (선택 유지용)
 */
export async function commitSequence(slide: Slide, list: { elementId: Id; index: number; anim: Animation }[]) {
  const perEl = new Map<Id, { from: number; anim: Animation }[]>();
  list.forEach((it, pos) => {
    const arr = perEl.get(it.elementId) ?? [];
    arr.push({ from: it.index, anim: { ...it.anim, order: pos } });
    perEl.set(it.elementId, arr);
  });
  const cmds: Command[] = [];
  for (const el of slide.elements) {
    const next = (perEl.get(el.id) ?? []).map((x) => x.anim);
    if (JSON.stringify(next) !== JSON.stringify(el.animations)) cmds.push({ type: "setAnimations", elementId: el.id, animations: next });
  }
  const remap = (r: AnimRef): AnimRef | null => {
    const arr = perEl.get(r.elementId);
    const i = arr?.findIndex((x) => x.from === r.index) ?? -1;
    return i >= 0 ? { elementId: r.elementId, index: i } : null;
  };
  if (cmds.length) await editor().apply(batch(cmds));
  return remap;
}

/* ---------- 선택된 애니메이션 (애니메이션 창의 행) ---------- */

interface AnimSelState {
  sel: AnimRef | null;
  setSel: (r: AnimRef | null) => void;
}
export const useAnimSel = create<AnimSelState>()((set) => ({ sel: null, setSel: (sel) => set({ sel }) }));

/** 리본 컨트롤이 다룰 애니메이션: 창에서 고른 것(선택 요소의 것이면) → 선택 요소의 첫 애니메이션 */
export function targetAnim(slide: Slide | undefined, selection: Id[], sel: AnimRef | null): SeqItem | null {
  const seq = slideSequence(slide);
  if (sel && (selection.length === 0 || selection.includes(sel.elementId))) {
    const hit = seq.find((s) => sameRef(sel, s));
    if (hit) return hit;
  }
  return seq.find((s) => selection.includes(s.elementId)) ?? null;
}

const curTarget = () => {
  const s = editor();
  return targetAnim(currentSlide(s), s.selection, useAnimSel.getState().sel);
};

export const maxOrder = (slide: Slide) => Math.max(-1, ...slide.elements.flatMap((e) => e.animations.map((a) => a.order)));

/* ---------- 동작 ---------- */

/** 갤러리에서 고름: 선택 요소의 대상 애니메이션 효과를 바꾸고, 없으면 새로 추가 */
export async function pickPreset(preset: AnimPreset | null) {
  const slide = currentSlide();
  const els = selectedElements();
  if (!slide || !els.length) return;
  if (preset === null) {
    await editor().apply(batch(els.map((el) => ({ type: "setAnimations", elementId: el.id, animations: [] }))));
    return;
  }
  const target = curTarget();
  let next = maxOrder(slide) + 1;
  const cmds: Command[] = els.map((el) => {
    const anims = el.animations.map((a) => ({ ...a }));
    if (target && target.elementId === el.id) {
      anims[target.index].preset = preset;
    } else if (anims.length) {
      const first = anims.reduce((m, a, i) => (a.order < anims[m].order ? i : m), 0);
      anims[first].preset = preset;
    } else {
      anims.push(newAnimation(preset, next++));
    }
    return { type: "setAnimations", elementId: el.id, animations: anims };
  });
  await editor().apply(batch(cmds));
}

/** 애니메이션 추가: 선택 요소마다 맨 뒤 순서로 하나 더 */
export async function addAnimation(preset: AnimPreset) {
  const slide = currentSlide();
  const els = selectedElements();
  if (!slide || !els.length) return;
  let next = maxOrder(slide) + 1;
  await editor().apply(
    batch(els.map((el) => ({ type: "setAnimations", elementId: el.id, animations: [...el.animations, newAnimation(preset, next++)] }))),
  );
  const last = els[els.length - 1];
  useAnimSel.getState().setSel({ elementId: last.id, index: last.animations.length });
}

/** 애니메이션 하나 수정 (ref 가 없으면 리본 대상) */
export async function updateAnim(patch: Partial<Animation>, ref: AnimRef | null = curTarget()) {
  const el = ref && currentSlide()?.elements.find((e) => e.id === ref.elementId);
  if (!el || !ref || !el.animations[ref.index]) return;
  const anims = el.animations.map((a, i) => (i === ref.index ? { ...a, ...patch } : a));
  await editor().apply({ type: "setAnimations", elementId: el.id, animations: anims });
}

export async function deleteAnim(ref: AnimRef) {
  const el = currentSlide()?.elements.find((e) => e.id === ref.elementId);
  if (!el) return;
  await editor().apply({ type: "setAnimations", elementId: el.id, animations: el.animations.filter((_, i) => i !== ref.index) });
  useAnimSel.getState().setSel(null);
}

/** 재생 순서에서 from 위치 항목을 to 위치로 옮긴다 */
export async function reorder(from: number, to: number) {
  const slide = currentSlide();
  const seq = slideSequence(slide);
  if (!slide || from === to || from < 0 || from >= seq.length) return;
  const list = seq.slice();
  const [moved] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(list.length, to)), 0, moved);
  const remap = await commitSequence(slide, list);
  useAnimSel.getState().setSel(remap(moved));
}

/** 순서 앞으로(-1) / 뒤로(+1) */
export async function moveTarget(delta: -1 | 1) {
  const t = curTarget();
  if (!t) return;
  const seq = slideSequence(currentSlide());
  const pos = seq.findIndex((s) => sameRef(t, s));
  if (pos < 0 || pos + delta < 0 || pos + delta >= seq.length) return;
  await reorder(pos, pos + delta);
}

/** 애니메이션 창 행 이름: 사용자 이름 우선, 없으면 텍스트 앞부분·요소 종류 */
export function elementLabel(el: Element): string {
  const named = customElementName(el, 18);
  if (named) return named;
  const c = el.content;
  if (c.type === "text") {
    const s = c.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join(" ").trim();
    return s ? (s.length > 18 ? `${s.slice(0, 18)}…` : s) : "텍스트";
  }
  if (c.type === "image") return c.alt || "그림";
  if (c.type === "shape") return shapeName(c.shape);
  return (c as { type: string }).type;
}

/* ---------- 시간표 (요소 × 클릭 표) ---------- */

export interface TimedItem extends SeqItem {
  /** 클릭 단계 안 시작 시각 (ms) */
  start: number;
  dur: number;
}

/** 재생 순서에 단계 안 시작 시각을 붙인다 (런타임 buildSteps 와 같은 규칙) */
export function timeline(seq: SeqItem[]): TimedItem[] {
  let step = -1;
  let prevStart = 0;
  let prevEnd = 0;
  return seq.map((it) => {
    if (it.step !== step) {
      step = it.step;
      prevStart = 0;
      prevEnd = 0;
    }
    const a = it.anim;
    const base = a.trigger === "after-previous" ? prevEnd : a.trigger === "with-previous" ? prevStart : 0;
    const start = base + a.delayMs;
    prevStart = start;
    prevEnd = start + a.durationMs;
    return { ...it, start, dur: a.durationMs };
  });
}

/**
 * 표에서 고친 시간표를 커밋한다: 단계·시작 시각으로 정렬하고 트리거·지연을 다시 매긴다.
 * 단계 0 = 슬라이드 시작 때 자동 재생. 빈 단계는 없어진다.
 * 앞 항목이 끝날 때 시작하면 "이전 효과 다음에"로 두어, 길이를 바꿔도 계단이 유지되게 한다.
 */
export async function commitTimeline(slide: Slide, items: { elementId: Id; index: number; anim: Animation; step: number; start: number; dur: number }[]) {
  const sorted = items.map((it, i) => ({ ...it, i })).sort((a, b) => a.step - b.step || a.start - b.start || a.i - b.i);
  let step = -1;
  let prevStart = 0;
  let prevEnd = 0;
  const list = sorted.map((it) => {
    const start = Math.max(0, Math.round(it.start));
    const dur = Math.max(50, Math.round(it.dur));
    let trigger: AnimTrigger;
    let delayMs: number;
    if (it.step !== step) {
      step = it.step;
      trigger = it.step === 0 ? "with-previous" : "on-click";
      delayMs = start;
    } else if (Math.abs(start - prevEnd) < 1) {
      trigger = "after-previous";
      delayMs = 0;
    } else {
      trigger = "with-previous";
      delayMs = start - prevStart;
    }
    prevStart = start;
    prevEnd = start + dur;
    return { elementId: it.elementId, index: it.index, anim: { ...it.anim, trigger, delayMs, durationMs: dur } };
  });
  return commitSequence(slide, list);
}

/* ---------- 애니메이션 복사 ---------- */

interface AnimPainterState {
  /** 복사해 둔 애니메이션 (없으면 꺼짐) */
  anims: Animation[] | null;
  sticky: boolean;
}
export const useAnimPainter = create<AnimPainterState>()(() => ({ anims: null, sticky: false }));

let painterSrc: Id | null = null;
let painterStartedAt = 0;
let painterUnsub: (() => void) | null = null;

/**
 * 한 번 누르면 다음에 고른 개체 하나에, 빠르게 두 번 누르면 끌 때까지 고르는 개체마다 붙인다.
 * 대상의 애니메이션은 복사한 것으로 바뀌고, 순서는 슬라이드 맨 뒤에 이어 붙는다. Esc 로 끝.
 */
export function toggleAnimPainter() {
  const st = useAnimPainter.getState();
  const src = selectedElements()[0];
  if (st.anims && !st.sticky && Date.now() - painterStartedAt < 400) {
    useAnimPainter.setState({ sticky: true });
    return;
  }
  if (st.anims) return stopAnimPainter();
  if (!src?.animations.length) return;
  startAnimPainter(src);
}

function startAnimPainter(src: Element) {
  painterUnsub?.();
  painterSrc = src.id;
  painterStartedAt = Date.now();
  const anims = clone([...src.animations].sort((a, b) => a.order - b.order));
  useAnimPainter.setState({ anims, sticky: false });
  document.body.classList.add("anim-painter");
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") stopAnimPainter();
  };
  window.addEventListener("keydown", onKey);
  const unsubStore = useEditor.subscribe((st, prev) => {
    if (st.selection === prev.selection || st.selection.length === 0) return;
    if (st.selection.length === 1 && st.selection[0] === painterSrc) return;
    const p = useAnimPainter.getState();
    if (!p.anims) return;
    const copied = p.anims;
    if (!p.sticky) stopAnimPainter();
    void pasteAnimations(copied);
  });
  painterUnsub = () => {
    unsubStore();
    window.removeEventListener("keydown", onKey);
  };
}

export function stopAnimPainter() {
  painterUnsub?.();
  painterUnsub = null;
  painterSrc = null;
  useAnimPainter.setState({ anims: null, sticky: false });
  document.body.classList.remove("anim-painter");
}

/** 고른 개체마다 애니메이션을 바꿔 붙인다 (Undo 1단계) */
async function pasteAnimations(anims: Animation[]) {
  const slide = currentSlide();
  const els = selectedElements();
  if (!slide || !els.length) return;
  const ids = new Set(els.map((e) => e.id));
  // 바뀌는 개체의 기존 애니메이션은 빼고 맨 뒤 순서를 센다
  let next = Math.max(-1, ...slide.elements.filter((e) => !ids.has(e.id)).flatMap((e) => e.animations.map((a) => a.order))) + 1;
  const cmds: Command[] = els.map((el) => ({
    type: "setAnimations",
    elementId: el.id,
    animations: anims.map((a) => ({ ...clone(a), order: next++ })),
  }));
  await editor().apply(batch(cmds));
}
