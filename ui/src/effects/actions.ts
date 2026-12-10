import { applyToSelection, batch } from "../editor/actions.ts";
import { currentSlide, editor } from "../editor/store.ts";
import { clone, type AmbientEffect, type Command, type Effect, type Element, type Id, type TransitionKind } from "../model.ts";

/** JS 효과 편집 동작. 모두 코어 커맨드 1회(= Undo 1단계). */

export type FxType = Effect["type"];
export type FxOf<T extends FxType> = Extract<Effect, { type: T }>;

export function findFx<T extends FxType>(el: Element | undefined, type: T): FxOf<T> | undefined {
  return el?.effects.find((e) => e.type === type) as FxOf<T> | undefined;
}

/** 같은 종류 효과를 교체(또는 null 이면 제거)하는 setEffects 커맨드 */
export function setFxCommand(el: Element, type: FxType, fx: Effect | null): Command | null {
  const rest = el.effects.filter((e) => e.type !== type);
  const effects = fx ? [...rest, clone(fx)] : rest;
  if (!fx && rest.length === el.effects.length) return null;
  return { type: "setEffects", elementId: el.id, effects };
}

/** 선택 요소들에 효과 설정/제거. fn 이 null 을 주면 제거 */
export function setSelectionFx(type: FxType, fn: (el: Element) => Effect | null) {
  return applyToSelection((el) => setFxCommand(el, type, fn(el)));
}

export async function setAmbient(ambient: AmbientEffect | null, slideIds?: Id[]) {
  const ids = slideIds ?? [editor().currentSlideId ?? ""];
  await editor().apply(batch(ids.filter(Boolean).map((slideId) => ({ type: "setSlideAmbient", slideId, ambient }))));
}

export function updateAmbient(patch: Partial<AmbientEffect>) {
  const a = currentSlide()?.ambient;
  if (a) return setAmbient({ ...a, ...patch });
}

export async function applyAmbientToAll() {
  const a = currentSlide()?.ambient ?? null;
  const ids = editor().doc?.slides.map((s) => s.id) ?? [];
  await setAmbient(a, ids);
}

export async function setSlideTransitionKind(kind: TransitionKind) {
  const s = currentSlide();
  if (!s) return;
  await editor().apply({
    type: "setSlideTransition",
    slideId: s.id,
    transition: { ...s.transition, kind, durationMs: s.transition.kind === "none" ? 900 : s.transition.durationMs },
  });
}

/** 요소 내용으로 짝 비교용 서명 (같은 텍스트·같은 그림·같은 도형) */
function signature(el: Element): string {
  const c = el.content;
  switch (c.type) {
    case "text":
      return "t:" + c.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
    case "image":
      return "i:" + c.assetId;
    case "shape":
      return "s:" + c.shape + JSON.stringify(el.style.fill);
    default:
      return c.type + ":" + el.id;
  }
}

/**
 * 이전 슬라이드와 내용이 같은 요소끼리 모프 키를 맞추고 현재 슬라이드 전환을 "모프" 로.
 * 반환: 짝지은 개수
 */
export async function autoMatchMorph(): Promise<number> {
  const s = editor();
  const doc = s.doc;
  const idx = doc?.slides.findIndex((x) => x.id === s.currentSlideId) ?? -1;
  if (!doc || idx <= 0) return 0;
  const prev = doc.slides[idx - 1];
  const cur = doc.slides[idx];
  const used = new Set<Id>();
  const cmds: Command[] = [];
  for (const el of cur.elements) {
    const sig = signature(el);
    const src = prev.elements.find((p) => !used.has(p.id) && signature(p) === sig);
    if (!src) continue;
    used.add(src.id);
    const key = findFx(src, "morphKey")?.key || findFx(el, "morphKey")?.key || `m-${src.id}`;
    for (const target of [src, el]) {
      const c = setFxCommand(target, "morphKey", { type: "morphKey", key });
      if (c) cmds.push(c);
    }
  }
  cmds.push({ type: "setSlideTransition", slideId: cur.id, transition: { ...cur.transition, kind: "morph", durationMs: Math.max(700, cur.transition.durationMs) } });
  await s.apply(batch(cmds));
  return used.size;
}
