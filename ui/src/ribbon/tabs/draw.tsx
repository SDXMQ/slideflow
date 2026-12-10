import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 그리기 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function DrawTab() {
  return (
    <RibbonGroup label="그리기">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "draw", label: "그리기", order: 30, Component: DrawTab };
export default tab;
