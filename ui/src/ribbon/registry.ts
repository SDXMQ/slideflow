import type { ComponentType } from "react";
import type { UiLevel } from "../editor/modePrefs.ts";

/**
 * 리본 탭 정의. ui/src/ribbon/tabs/ 안의 각 파일이 `export default` 로 하나씩 내보내면
 * 자동으로 등록된다 (공용 목록 파일을 고칠 필요 없음).
 */
export interface RibbonTabDef {
  /** 고유 id (예: "home"). editor.activeTab 값 */
  id: string;
  /** 탭 이름 (예: "홈") */
  label: string;
  /** 탭 바 정렬 순서 (작을수록 왼쪽) */
  order: number;
  /** 리본 내용 */
  Component: ComponentType;
  /**
   * 탭 바 대신 전체 화면(백스테이지)을 여는 탭이면 true. ("파일" 탭)
   * 이 경우 Component는 전체 화면으로 그려지고 onClose를 받는다.
   */
  backstage?: boolean;
  /** 선택 상태에 따라 보이는 상황별 탭이면, 보일지 판단하는 함수 */
  visible?: () => boolean;
  /** "frontend" 면 프론트엔드 모드에서만 보인다 (editor/mode.ts). 없으면 두 모드 모두 */
  level?: UiLevel;
}

const modules = import.meta.glob<{ default: RibbonTabDef }>("./tabs/*.tsx", { eager: true });

export const ribbonTabs: RibbonTabDef[] = Object.values(modules)
  .map((m) => m.default)
  .filter(Boolean)
  .sort((a, b) => a.order - b.order);
