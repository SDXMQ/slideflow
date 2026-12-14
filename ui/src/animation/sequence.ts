import { LogIn, LogOut, Move, Route, Star, type LucideIcon } from "lucide-react";
import { create } from "zustand";
import { batch } from "../editor/actions.ts";
import { currentSlide, editor, selectedElements, useEditor } from "../editor/store.ts";
import { clone, type AnimPreset, type AnimTrigger, type Animation, type Command, type Element, type Id, type Slide } from "../model.ts";
import { shapeName } from "../shapes/catalog.ts";
import { simplify } from "../shapes/pathGeom.ts";

/**
 * 슬라이드 애니메이션 순서 모델 (애니메이션 탭·애니메이션 창 공용).
 *
 * 요소마다 `animations[]` 를 갖고, 슬라이드 안 재생 순서는 각 애니메이션의 `order` 키로 정한다.
 * 정렬 키 = (order, 요소 z 순서, 요소 안 인덱스) — 코어 export/html.rs `anim_sequence` 와 같다.
 * 순서를 바꿀 때는 슬라이드의 모든 애니메이션 order 를 0..n 으로 다시 매기고,
 * 바뀐 요소마다 setAnimations 를 Batch 1개(= Undo 1단계)로 커밋한다.
 */

export type AnimKind = "entrance" | "emphasis" | "exit" | "move" | "path";

export interface PresetInfo {
  preset: AnimPreset;
  label: string;
  kind: AnimKind;
  /** 방향을 효과 옵션에서 고르는 계열 (프리셋 이름 = 계열-방향) */
  family?: "slide-in" | "slide-out" | "wipe-in" | "wipe-out";
  /** 효과 옵션에서 고르는 값: 색(채우기·글꼴 색) / 정도(투명) / 크기(크게/작게) */
  option?: "color" | "amount" | "size";
  /** 이동 경로 프리셋: 점 목록 (원래 자리 기준 px) */
  path?: [number, number][];
  /** 갤러리·메뉴 항목 키 (이동 경로는 프리셋 이름이 같아서) */
  id?: string;
  /** 사용자 지정 경로: 고르면 슬라이드에 직접 그린다 */
  draw?: AnimPathDraw;
}

/** 사용자 지정 이동 경로를 그리는 방법 */
export type AnimPathDraw = "line" | "curve" | "freeform" | "scribble";

/** 원 둘레 점 (원점에서 시작해 한 바퀴) */
function circlePath(r: number, n = 24): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return [Math.round(r * Math.sin(t)), Math.round(r * (1 - Math.cos(t)))];
  });
}
/** 반원 호 (오른쪽으로, 위로 볼록) */
function arcPath(w: number, h: number, n = 16): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [Math.round(w * t), Math.round(-h * Math.sin(Math.PI * t))];
  });
}
/** S 곡선 */
function wavePath(w: number, h: number, n = 24): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [Math.round(w * t), Math.round(-h * Math.sin(Math.PI * 2 * t))];
  });
}

/** 이동 경로 프리셋 (preset 은 모두 motion-path, path 로 구분) */
export const PATH_PRESETS: PresetInfo[] = [
  { id: "path-down", preset: "motion-path", label: "선: 아래로", kind: "path", path: [[0, 0], [0, 300]] },
  { id: "path-up", preset: "motion-path", label: "선: 위로", kind: "path", path: [[0, 0], [0, -300]] },
  { id: "path-right", preset: "motion-path", label: "선: 오른쪽", kind: "path", path: [[0, 0], [400, 0]] },
  { id: "path-left", preset: "motion-path", label: "선: 왼쪽", kind: "path", path: [[0, 0], [-400, 0]] },
  { id: "path-arc", preset: "motion-path", label: "호", kind: "path", path: arcPath(400, 200) },
  { id: "path-turn", preset: "motion-path", label: "회전", kind: "path", path: [[0, 0], [250, 0], [330, 30], [360, 110], [360, 300]] },
  { id: "path-circle", preset: "motion-path", label: "원", kind: "path", path: circlePath(160) },
  { id: "path-wave", preset: "motion-path", label: "물결", kind: "path", path: wavePath(500, 80) },
  { id: "path-zigzag", preset: "motion-path", label: "지그재그", kind: "path", path: [[0, 0], [100, -80], [200, 0], [300, -80], [400, 0]] },
  { id: "path-draw-line", preset: "motion-path", label: "사용자 지정: 선", kind: "path", draw: "line" },
  { id: "path-draw-curve", preset: "motion-path", label: "사용자 지정: 곡선", kind: "path", draw: "curve" },
  { id: "path-draw-freeform", preset: "motion-path", label: "사용자 지정: 자유형", kind: "path", draw: "freeform" },
  { id: "path-draw-scribble", preset: "motion-path", label: "사용자 지정: 낙서", kind: "path", draw: "scribble" },
];

export const PRESETS: PresetInfo[] = [
  { preset: "fade-in", label: "페이드", kind: "entrance" },
  { preset: "slide-in-up", label: "날아오기", kind: "entrance", family: "slide-in" },
  { preset: "slide-in-left", label: "왼쪽에서", kind: "entrance", family: "slide-in" },
  { preset: "slide-in-right", label: "오른쪽에서", kind: "entrance", family: "slide-in" },
  { preset: "slide-in-down", label: "위에서", kind: "entrance", family: "slide-in" },
  { preset: "zoom-in", label: "확대", kind: "entrance" },
  { preset: "blur-in", label: "흐림 해제", kind: "entrance" },
  { preset: "typewriter", label: "타자기", kind: "entrance" },
  { preset: "appear", label: "나타내기", kind: "entrance" },
  { preset: "wipe-in-up", label: "닦아내기", kind: "entrance", family: "wipe-in" },
  { preset: "split-in", label: "나누기", kind: "entrance" },
  { preset: "wheel-in", label: "바퀴", kind: "entrance" },
  { preset: "grow-turn-in", label: "확대/회전", kind: "entrance" },
  { preset: "swivel-in", label: "회전하며 나타내기", kind: "entrance" },
  { preset: "bounce-in", label: "튀기기", kind: "entrance" },
  { preset: "float-in", label: "떠오르기", kind: "entrance" },
  { preset: "rise-up", label: "올라오기", kind: "entrance" },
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
  { preset: "teeter", label: "시소", kind: "emphasis" },
  { preset: "color-pulse", label: "색 펄스", kind: "emphasis", option: "color" },
  { preset: "bold-flash", label: "굵게 깜박이기", kind: "emphasis" },
  { preset: "grow-shrink", label: "크게/작게", kind: "emphasis", option: "size" },
  { preset: "darken", label: "어둡게", kind: "emphasis" },
  { preset: "lighten", label: "밝게", kind: "emphasis" },
  { preset: "desaturate", label: "흑백으로", kind: "emphasis" },
  { preset: "fade-out", label: "페이드", kind: "exit" },
  { preset: "slide-out-down", label: "날아가기", kind: "exit", family: "slide-out" },
  { preset: "slide-out-left", label: "왼쪽으로", kind: "exit", family: "slide-out" },
  { preset: "slide-out-right", label: "오른쪽으로", kind: "exit", family: "slide-out" },
  { preset: "slide-out-up", label: "아래로", kind: "exit", family: "slide-out" },
  { preset: "zoom-out", label: "축소", kind: "exit" },
  { preset: "blur-out", label: "흐리게", kind: "exit" },
  { preset: "disappear", label: "사라지기", kind: "exit" },
  { preset: "wipe-out-down", label: "닦아내기", kind: "exit", family: "wipe-out" },
  { preset: "split-out", label: "나누기", kind: "exit" },
  { preset: "wheel-out", label: "바퀴", kind: "exit" },
  { preset: "shrink-turn-out", label: "축소/회전", kind: "exit" },
  { preset: "swivel-out", label: "회전하며 사라지기", kind: "exit" },
  { preset: "bounce-out", label: "튀기기", kind: "exit" },
  { preset: "float-out", label: "떠내려가기", kind: "exit" },
  { preset: "sink-down", label: "가라앉기", kind: "exit" },
];

/** 방향 계열의 다른 방향 프리셋 (wipe-in-left 등) → 갤러리 대표 항목 정보 */
function familyOf(p: AnimPreset): PresetInfo | undefined {
  const m = /^(slide|wipe)-(in|out)-(left|right|up|down)$/.exec(p);
  if (!m) return undefined;
  const fam = `${m[1]}-${m[2]}`;
  const base = PRESETS.find((x) => x.family === fam);
  return base && { ...base, preset: p };
}

export const KIND_LABEL: Record<AnimKind, string> = { entrance: "나타내기", emphasis: "강조", exit: "끝내기", move: "움직이기", path: "이동 경로" };
export const KIND_ICON: Record<AnimKind, LucideIcon> = { entrance: LogIn, emphasis: Star, exit: LogOut, move: Move, path: Route };
/** 녹화·직접 편집으로 만드는 움직임 (갤러리에는 없다) */
export const MOVE_INFO: PresetInfo = { preset: "move-to", label: "움직이기", kind: "move" };

export const TRIGGERS: { value: AnimTrigger; label: string }[] = [
  { value: "on-click", label: "클릭할 때" },
  { value: "with-previous", label: "이전 효과와 함께" },
  { value: "after-previous", label: "이전 효과 다음에" },
];

export const PATH_INFO: PresetInfo = { preset: "motion-path", label: "사용자 지정 경로", kind: "path" };

/** 애니메이션 하나의 표시 정보. 이동 경로는 점 모양으로 프리셋을 찾는다 */
export function presetInfo(p: AnimPreset, anim?: Animation): PresetInfo {
  if (p === "move-to") return MOVE_INFO;
  if (p === "motion-path") {
    const key = JSON.stringify(anim?.path ?? []);
    return PATH_PRESETS.find((x) => JSON.stringify(x.path) === key) ?? PATH_INFO;
  }
  return PRESETS.find((x) => x.preset === p) ?? familyOf(p) ?? PRESETS[0];
}

/** 갤러리·메뉴에서 고를 모든 효과 (종류 순서: 나타내기 → 강조 → 끝내기 → 이동 경로) */
export const ALL_PRESETS: PresetInfo[] = [...PRESETS, ...PATH_PRESETS];
export const infoKey = (i: PresetInfo) => i.id ?? i.preset;

const DEFAULT_MS: Record<AnimKind, number> = { entrance: 600, emphasis: 800, exit: 500, move: 800, path: 2000 };

export function newAnimation(preset: AnimPreset, order: number, trigger: AnimTrigger = "on-click", extra: Partial<Animation> = {}): Animation {
  const kind = preset === "motion-path" ? "path" : presetInfo(preset).kind;
  return { preset, trigger, delayMs: 0, durationMs: DEFAULT_MS[kind], easing: kind === "path" ? "ease-in-out" : "ease-out", order, ...extra };
}

/** 프리셋 정보로 만들 때 붙는 값 (이동 경로 점) */
export const extraOf = (i: PresetInfo): Partial<Animation> => (i.path ? { path: i.path.map((p) => [p[0], p[1]] as [number, number]) } : {});

/** 애니메이션 하나를 가리키는 참조 (요소 id + 요소 안 인덱스) */
export interface AnimRef {
  elementId: Id;
  index: number;
}

export interface SeqItem extends AnimRef {
  anim: Animation;
  element: Element;
  /** 0부터: 클릭 단계 번호 (첫 on-click 전의 자동 재생은 0). 트리거 효과는 -1 */
  step: number;
}

/** 슬라이드의 모든 애니메이션을 재생 순서대로 */
export function slideSequence(slide: Slide | undefined): SeqItem[] {
  if (!slide) return [];
  const items = slide.elements.flatMap((element, ei) =>
    element.animations.map((anim, index) => ({ elementId: element.id, index, anim, element, ei, step: 0 })),
  );
  items.sort((a, b) => a.anim.order - b.anim.order || a.ei - b.ei || a.index - b.index);
  // 트리거 효과(요소를 누를 때 재생)는 클릭 순서에서 빠져 맨 뒤에 트리거 요소별로 모인다 (런타임 buildSteps 와 같다)
  const isTrig = (it: { anim: Animation }) => !!it.anim.triggerEl && slide.elements.some((e) => e.id === it.anim.triggerEl);
  const trig = items.filter(isTrig);
  trig.sort((a, b) => (triggerKey(a.anim) < triggerKey(b.anim) ? -1 : triggerKey(a.anim) > triggerKey(b.anim) ? 1 : 0));
  items.splice(0, items.length, ...items.filter((it) => !isTrig(it)), ...trig);
  let step = 0;
  items.forEach((it) => {
    if (isTrig(it)) {
      it.step = -1;
      return;
    }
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

/** 이 효과가 트리거(요소를 누를 때 재생)인지 */
export const isTriggered = (it: SeqItem) => it.step < 0;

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

/* ---------- 효과 겹치기 (갤러리에서 골라도 바꾸지 않고 더함) ---------- */

const STACK_KEY = "slideflow.anim.stack";
interface AnimPrefs {
  stack: boolean;
  setStack: (v: boolean) => void;
}
export const useAnimPrefs = create<AnimPrefs>()((set) => ({
  stack: typeof localStorage !== "undefined" && localStorage.getItem(STACK_KEY) === "1",
  setStack: (stack) => {
    try {
      localStorage.setItem(STACK_KEY, stack ? "1" : "0");
    } catch {
      /* 저장 못 해도 이번 실행에는 적용 */
    }
    set({ stack });
  },
}));

/**
 * 갤러리에서 고름: 선택 요소의 대상 애니메이션 효과를 바꾸고, 없으면 새로 추가.
 * 효과 겹치기가 켜져 있거나 add 면 바꾸지 않고 하나 더 붙인다 (Shift+클릭).
 */
export async function pickPreset(info: PresetInfo | null, add = false) {
  const slide = currentSlide();
  const els = selectedElements();
  if (!slide || !els.length) return;
  if (info?.draw) return startPathDraw(info.draw, add || useAnimPrefs.getState().stack);
  if (info === null) {
    await editor().apply(batch(els.map((el) => ({ type: "setAnimations", elementId: el.id, animations: [] }))));
    return;
  }
  if (add || useAnimPrefs.getState().stack) return addAnimation(info);
  const target = curTarget();
  let next = maxOrder(slide) + 1;
  const patch = (a: Animation): Animation => {
    const { path: _p, ...rest } = a;
    return { ...rest, preset: info.preset, ...extraOf(info) };
  };
  const cmds: Command[] = els.map((el) => {
    let anims = el.animations.map((a) => ({ ...a }));
    if (target && target.elementId === el.id) {
      anims[target.index] = patch(anims[target.index]);
    } else if (anims.length) {
      const first = anims.reduce((m, a, i) => (a.order < anims[m].order ? i : m), 0);
      anims = anims.map((a, i) => (i === first ? patch(a) : a));
    } else {
      anims.push(newAnimation(info.preset, next++, "on-click", extraOf(info)));
    }
    return { type: "setAnimations", elementId: el.id, animations: anims };
  });
  await editor().apply(batch(cmds));
}

/** 애니메이션 추가: 대상 요소(기본은 선택 요소)마다 맨 뒤 순서로 하나 더 */
export async function addAnimation(info: PresetInfo | AnimPreset, ids?: Id[]) {
  const pi = typeof info === "string" ? presetInfo(info) : info;
  if (pi.draw) {
    if (ids?.length) editor().setSelection(ids);
    return startPathDraw(pi.draw, true);
  }
  const slide = currentSlide();
  const els = ids ? (slide?.elements.filter((e) => ids.includes(e.id)) ?? []) : selectedElements();
  if (!slide || !els.length) return;
  let next = maxOrder(slide) + 1;
  await editor().apply(
    batch(
      els.map((el) => ({
        type: "setAnimations",
        elementId: el.id,
        animations: [...el.animations, newAnimation(pi.preset, next++, "on-click", extraOf(pi))],
      })),
    ),
  );
  const last = els[els.length - 1];
  useAnimSel.getState().setSel({ elementId: last.id, index: last.animations.length });
}

/* ---------- 사용자 지정 이동 경로 그리기 ---------- */

/** 그리기 도구 값 (editor().tool). 캔버스 그리기: canvas/layers/pathDraw.tsx */
export const animPathOfTool = (tool: string): AnimPathDraw | null => {
  const k = tool.startsWith("anim-path:") ? tool.slice(10) : "";
  return k === "line" || k === "curve" || k === "freeform" || k === "scribble" ? k : null;
};

/** 그린 경로를 새 효과로 붙일지 (아니면 대상 효과를 바꾼다) */
let drawAdds = false;

export function startPathDraw(kind: AnimPathDraw, add: boolean) {
  drawAdds = add;
  editor().setTool(`anim-path:${kind}`);
}

/** 경로 점 한도 (코어 검사와 같다) */
const PATH_MAX = 500;

/**
 * 그린 점들(스테이지 px)을 선택 요소의 이동 경로로. 첫 점이 요소의 지금 자리가 되도록 옮긴다
 * (요소는 그린 모양대로 움직이고 시작할 때 튀지 않는다).
 */
export async function finishPathDraw(points: [number, number][]) {
  const els = selectedElements();
  if (!els.length || points.length < 2) return;
  let pts = points;
  for (let tol = 1; pts.length > PATH_MAX; tol *= 2) pts = simplify(points, tol);
  const [x0, y0] = pts[0];
  const path = pts.map(([x, y]) => [Math.round(x - x0), Math.round(y - y0)] as [number, number]);
  const info: PresetInfo = { ...PATH_INFO, path };
  if (drawAdds) await addAnimation(info);
  else await pickPreset(info);
}

/** 효과 복제: 같은 요소에 바로 뒤 순서로 "이전 효과와 함께" 사본을 넣는다 */
export async function duplicateAnim(ref: AnimRef) {
  const slide = currentSlide();
  const seq = slideSequence(slide);
  const pos = seq.findIndex((s) => sameRef(ref, s));
  if (!slide || pos < 0) return;
  const src = seq[pos];
  const list: { elementId: Id; index: number; anim: Animation }[] = seq.map((s) => ({ elementId: s.elementId, index: s.index, anim: s.anim }));
  const copyIndex = src.element.animations.length;
  list.splice(pos + 1, 0, { elementId: src.elementId, index: copyIndex, anim: { ...clone(src.anim), trigger: "with-previous", delayMs: 0 } });
  const remap = await commitSequence(slide, list);
  useAnimSel.getState().setSel(remap({ elementId: src.elementId, index: copyIndex }));
}

/** 효과 바꾸기 (경로 점 포함) */
export async function changeEffect(ref: AnimRef, info: PresetInfo) {
  const el = currentSlide()?.elements.find((e) => e.id === ref.elementId);
  const a = el?.animations[ref.index];
  if (!el || !a) return;
  const { path: _p, ...rest } = a;
  await updateAnim({ ...rest, preset: info.preset, path: info.path ? extraOf(info).path : undefined }, ref);
}

/** 이 효과부터 재생 (그 효과의 클릭 단계를 미리 본다) */
export function stepOf(ref: AnimRef): number {
  return slideSequence(currentSlide()).find((s) => sameRef(ref, s))?.step ?? 0;
}

/** 애니메이션 하나 수정 (ref 가 없으면 리본 대상) */
export async function updateAnim(patch: Partial<Animation>, ref: AnimRef | null = curTarget()) {
  const el = ref && currentSlide()?.elements.find((e) => e.id === ref.elementId);
  if (!el || !ref || !el.animations[ref.index]) return;
  // 값이 undefined 인 키는 지운다 (선택 사항 끄기)
  const merge = (a: Animation) => {
    const out: Record<string, unknown> = { ...a, ...patch };
    for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
    return out as unknown as Animation;
  };
  const anims = el.animations.map((a, i) => (i === ref.index ? merge(a) : a));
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

/** 애니메이션 창 행 이름: 텍스트 앞부분 또는 요소 종류 */
export function elementLabel(el: Element): string {
  const c = el.content;
  if (c.type === "text") {
    const s = c.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join(" ").trim();
    return s ? (s.length > 18 ? `${s.slice(0, 18)}…` : s) : "텍스트";
  }
  if (c.type === "image") return c.alt || "그림";
  if (c.type === "shape") return shapeName(c.shape);
  if (c.type === "path") return "자유형";
  if (c.type === "video") return "비디오";
  if (c.type === "audio") return "오디오";
  return (c as { type: string }).type;
}

/* ---------- 트리거 (누를 때 · 미디어 책갈피에 닿을 때) ---------- */

/** 트리거 묶음 키: 누를 때 = 요소 id, 책갈피 = "요소id@책갈피id" (런타임 buildSteps 와 같다). 없으면 "" */
export const triggerKey = (a: Animation) => (a.triggerEl ? a.triggerEl + (a.triggerMark ? `@${a.triggerMark}` : "") : "");

/** triggerKey 값 → 애니메이션 패치 ("" 이면 클릭 순서대로) */
export function triggerPatch(key: string): Pick<Animation, "triggerEl" | "triggerMark"> {
  const [el, mark] = key.split("@");
  return { triggerEl: el || undefined, triggerMark: el && mark ? mark : undefined };
}

/** 트리거 설명: "제목 누를 때" / "비디오 책갈피 '후렴'에 닿을 때" */
export function triggerLabel(slide: Slide | null | undefined, a: Animation): string {
  const el = slide?.elements.find((e) => e.id === a.triggerEl);
  const name = el ? elementLabel(el) : "?";
  if (!a.triggerMark) return `${name} 누를 때`;
  const c = el?.content;
  const b = c && (c.type === "video" || c.type === "audio") ? c.media.bookmarks?.find((x) => x.id === a.triggerMark) : undefined;
  return `${name} 책갈피 '${b?.name || a.triggerMark}'에 닿을 때`;
}

/** 트리거로 고를 수 있는 것: 다른 요소를 누를 때 + 미디어(자기 자신 포함) 책갈피. value 는 triggerKey */
export function triggerChoices(slide: Slide | null | undefined, selfId: string): { value: string; label: string; mark: boolean }[] {
  const out: { value: string; label: string; mark: boolean }[] = [];
  for (const e of slide?.elements ?? []) if (e.id !== selfId) out.push({ value: e.id, label: `${elementLabel(e)} 누를 때`, mark: false });
  for (const e of slide?.elements ?? []) {
    const c = e.content;
    if (c.type !== "video" && c.type !== "audio") continue;
    for (const b of c.media.bookmarks ?? []) out.push({ value: `${e.id}@${b.id}`, label: `${elementLabel(e)} 책갈피 '${b.name || b.id}'`, mark: true });
  }
  return out;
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
export async function commitTimeline(slide: Slide, all: { elementId: Id; index: number; anim: Animation; step: number; start: number; dur: number }[]) {
  // 트리거 효과(step -1)는 표에 없으므로 그대로 맨 뒤에 둔다
  const items = all.filter((it) => it.step >= 0);
  const keep = all.filter((it) => it.step < 0).map((it) => ({ elementId: it.elementId, index: it.index, anim: it.anim }));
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
  return commitSequence(slide, [...list, ...keep]);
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
