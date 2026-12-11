import type { ReactNode } from "react";
import { useEditor } from "./store.ts";

/**
 * 화면 모드 (프런트 전용, localStorage 에 기억).
 *
 * - 프레젠테이션 모드(presentation): PowerPoint 에 있는 기능은 모두 여기서 쓴다. 처음 실행 기본값.
 * - 프론트엔드 모드(frontend): 프레젠테이션 모드의 모든 기능 + 웹 개발용 코드 단위 기능
 *   (요소 id·클래스·CSS, 개발 탭, 오토 레이아웃, 컴포넌트, 디자인 토큰, 반응형, 상태 CSS, 스크립트, 코드 보기, zip 내보내기 등).
 *
 * 모드는 **보이는 것만** 바꾼다. 문서와 저장 형식은 같아서 모드를 바꿔도 문서는 그대로다.
 * 예전 이름(쉬운 모드 "easy" / 고급 모드 "advanced")으로 저장된 값은 읽을 때 새 이름으로 바뀐다 (modePrefs.ts).
 * 프론트엔드 전용 표시: 탭은 `RibbonTabDef.level`, 작업 창은 `PaneDef.level`,
 * 그룹은 `<RibbonGroup frontend>`, 버튼·메뉴 하나는 `<FrontendOnly>` 로 감싼다. (docs/UI-API.md §8)
 * PowerPoint 에 같은 기능이 있으면 프론트엔드 전용으로 숨기지 않는다.
 */
export { isVisibleIn, loadAskMode, loadMode, MODE_ASK_KEY, MODE_STORAGE_KEY, normalizeMode, saveAskMode, saveMode } from "./modePrefs.ts";
export type { UiLevel, UiMode } from "./modePrefs.ts";

/** 훅: 프론트엔드 모드인지 */
export const useIsFrontend = () => useEditor((s) => s.mode === "frontend");

/** 프론트엔드 모드에서만 children 을 그린다 (버튼·메뉴 항목 하나 단위로 숨길 때) */
export function FrontendOnly({ children }: { children: ReactNode }) {
  return useIsFrontend() ? children : null;
}
