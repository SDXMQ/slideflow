import type { ReactNode } from "react";
import { useEditor } from "./store.ts";

/**
 * 화면 모드 (프런트 전용, localStorage 에 기억).
 *
 * - 쉬운 모드(easy): 처음 쓰는 사람용. 자주 쓰는 기능만 보이고 세부 속성은 숨긴다.
 * - 고급 모드(advanced): 프런트엔드 디자이너용. 모든 탭·그룹·작업 창과 세부 속성이 보인다.
 *
 * 모드는 **보이는 것만** 바꾼다. 문서와 저장 형식은 같아서 모드를 바꿔도 문서는 그대로다.
 * 고급 기능 표시: 탭은 `RibbonTabDef.level`, 작업 창은 `PaneDef.level`,
 * 그룹은 `<RibbonGroup advanced>`, 버튼·메뉴 하나는 `<Advanced>` 로 감싼다. (docs/UI-API.md §8)
 */
export { isVisibleIn, loadAskMode, loadMode, MODE_ASK_KEY, MODE_STORAGE_KEY, saveAskMode, saveMode } from "./modePrefs.ts";
export type { UiLevel, UiMode } from "./modePrefs.ts";

/** 훅: 고급 모드인지 */
export const useIsAdvanced = () => useEditor((s) => s.mode === "advanced");

/** 고급 모드에서만 children 을 그린다 (버튼·메뉴 항목 하나 단위로 숨길 때) */
export function Advanced({ children }: { children: ReactNode }) {
  return useIsAdvanced() ? children : null;
}
