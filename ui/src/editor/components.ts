import type { ComponentOverride, ComponentRef, Element, Id, Presentation } from "../model.ts";
import { currentSlide, editor } from "./store.ts";

/**
 * 프론트엔드 모드 재사용 컴포넌트 (Figma 의 Component / Instance). 인스턴스 맞추기·재정의 표시는
 * 코어 components.rs 가 커맨드마다 하고, 여기서는 만들기·넣기·분리 커맨드만 보낸다.
 */

export interface ComponentInfo {
  id: Id;
  name: string;
  slideId: Id;
}

export const componentOf = (el: Element | undefined): ComponentRef | undefined => el?.web?.component;

/** 문서의 원본 컴포넌트 (슬라이드 순서) */
export function listComponents(doc: Presentation | null): ComponentInfo[] {
  if (!doc) return [];
  return doc.slides.flatMap((s) =>
    s.elements.flatMap((e) => (e.web?.component?.type === "main" ? [{ id: e.id, name: e.web.component.name, slideId: s.id }] : [])),
  );
}

export function componentName(doc: Presentation | null, mainId: Id): string | undefined {
  return listComponents(doc).find((c) => c.id === mainId)?.name;
}

export const OVERRIDE_LABEL: Record<ComponentOverride, string> = {
  style: "채우기·테두리",
  effects: "효과",
  content: "내용",
  web: "클래스·CSS",
  size: "크기",
  position: "위치",
};

/** 선택한 개체를 원본 컴포넌트로 */
export async function makeComponent(el: Element, name?: string) {
  const n = listComponents(editor().doc).length + 1;
  return editor().apply({ type: "setComponent", elementId: el.id, component: { type: "main", name: name?.trim() || `컴포넌트 ${n}` } });
}

export async function renameComponent(el: Element, name: string) {
  if (componentOf(el)?.type !== "main" || !name.trim()) return false;
  return editor().apply({ type: "setComponent", elementId: el.id, component: { type: "main", name: name.trim() } });
}

/** 원본 연결만 끊는다 (원본 개체는 남고, 그 인스턴스는 더 이상 따라 바뀌지 않음) */
export async function unmakeComponent(el: Element) {
  return editor().apply({ type: "setComponent", elementId: el.id, component: null });
}

/** 현재 슬라이드에 인스턴스 넣고 선택. 원본과 같은 슬라이드면 옆으로 비켜 놓는다 */
export async function placeInstance(mainId: Id) {
  const s = editor();
  const slide = currentSlide(s);
  const main = s.doc?.slides.flatMap((x) => x.elements).find((e) => e.id === mainId);
  if (!slide || !main) return;
  const same = slide.elements.some((e) => e.id === mainId);
  const size = s.doc?.meta.size ?? { width: 1920, height: 1080 };
  const x = same ? main.frame.x + 40 : Math.round((size.width - main.frame.w) / 2);
  const y = same ? main.frame.y + 40 : Math.round((size.height - main.frame.h) / 2);
  const before = new Set(slide.elements.map((e) => e.id));
  if (!(await s.apply({ type: "insertInstance", slideId: slide.id, mainId, x, y }))) return;
  const root = currentSlide()?.elements.find((e) => !before.has(e.id) && e.web?.component?.type === "instance");
  if (root) editor().setSelection([root.id]);
}

/** 원본이 있는 슬라이드로 가서 원본 선택 */
export function goToMain(mainId: Id) {
  const s = editor();
  const slide = s.doc?.slides.find((x) => x.elements.some((e) => e.id === mainId));
  if (!slide) return;
  if (slide.id !== s.currentSlideId) s.selectSlide(slide.id);
  editor().setSelection([mainId]);
}

/** 부품이면 그 부품의 원본 쪽 개체 id 를 따라 올라가 인스턴스 원본 컴포넌트를 찾는다 */
export function instanceRootOf(slideEls: Element[], id: Id): Element | undefined {
  const byChild = new Map<Id, Element>();
  for (const e of slideEls) if (e.content.type === "frame") for (const c of e.content.children ?? []) byChild.set(c, e);
  let cur = slideEls.find((e) => e.id === id);
  for (let i = 0; cur && i < 64; i++) {
    if (componentOf(cur)?.type === "instance") return cur;
    cur = byChild.get(cur.id);
  }
  return undefined;
}

export async function detachInstance(rootId: Id) {
  return editor().apply({ type: "detachInstance", elementId: rootId });
}

export async function resetOverrides(rootId: Id) {
  return editor().apply({ type: "resetOverrides", elementId: rootId });
}
