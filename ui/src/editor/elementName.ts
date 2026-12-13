import type { Element } from "../model.ts";

/** 긴 라벨을 최대 글자 수로 줄인다 */
export function clipLabel(s: string, max = 28): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** 사용자 지정 개체 이름(el.name)을 반환한다. 비어 있으면 null */
export function customElementName(el: Pick<Element, "name">, max = 28): string | null {
  const n = el.name?.trim();
  return n ? clipLabel(n, max) : null;
}

/** 개체 목록 등에서 사용자 지정 이름 우선, 없으면 기본 이름을 반환한다 */
export function resolveElementName(el: Pick<Element, "name">, fallback: string, max = 28): string {
  return customElementName(el, max) ?? fallback;
}
