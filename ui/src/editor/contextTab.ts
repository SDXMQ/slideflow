import type { Content, Element } from "../model.ts";

/** 특정 개체가 하나 선택됐을 때만 나타나는 상황별 리본 탭 */
export const CONTEXT_TABS = new Set(["picture", "table", "zoom", "playback"]);

/** 개체 종류에 대응하는 상황별 탭 id (없으면 null) */
export function contextTabForType(type: Content["type"] | undefined): string | null {
  if (type === "image") return "picture";
  if (type === "table") return "table";
  if (type === "zoom") return "zoom";
  if (type === "video" || type === "audio") return "playback";
  return null;
}

/** 개체를 새로 넣거나 더블클릭·편집 진입할 때 이동할 탭 (그대로 둘 종류면 null) */
export function tabOnInsertOrActivate(type: Content["type"] | undefined): string | null {
  const ctx = contextTabForType(type);
  if (ctx) return ctx;
  if (type === "text") return "home";
  return null;
}

/** 선택이 바뀌었을 때 현재 활성 탭을 유지할지 상황별 탭/홈으로 바꿀지 결정 */
export function resolveTabOnSelection(activeTab: string, view: string, selected: Element[]): string {
  if (view === "master") return activeTab;
  if (!CONTEXT_TABS.has(activeTab)) return activeTab;
  if (selected.length === 1) return contextTabForType(selected[0].content.type) ?? "home";
  return "home";
}
