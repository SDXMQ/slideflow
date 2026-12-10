import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 애니메이션 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function AnimationsTab() {
  return (
    <RibbonGroup label="애니메이션">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "animations", label: "애니메이션", order: 60, Component: AnimationsTab };
export default tab;
