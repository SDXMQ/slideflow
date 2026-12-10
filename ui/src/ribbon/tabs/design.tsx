import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 디자인 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function DesignTab() {
  return (
    <RibbonGroup label="디자인">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "design", label: "디자인", order: 40, Component: DesignTab };
export default tab;
