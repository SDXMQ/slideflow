import type { ComponentType } from "react";
import type { UiLevel } from "../editor/modePrefs.ts";

/**
 * 오른쪽 작업 창(애니메이션 창, 메모, 서식 등). ui/src/panes/ 안 파일이
 * `export default` 로 하나씩 내보내면 등록된다. 여닫기: editor().toggleRightPane(id)
 */
export interface PaneDef {
  id: string;
  title: string;
  Component: ComponentType;
  /** 기본 폭(px) */
  width?: number;
  /** "frontend" 면 프론트엔드 모드에서만 메뉴에 보인다 (editor/mode.ts). 없으면 두 모드 모두 */
  level?: UiLevel;
}

const modules = import.meta.glob<{ default: PaneDef }>("./*.tsx", { eager: true });

export const panes: Record<string, PaneDef> = Object.fromEntries(
  Object.values(modules)
    .map((m) => m.default)
    .filter(Boolean)
    .map((p) => [p.id, p]),
);
