import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 전환 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function TransitionsTab() {
  return (
    <RibbonGroup label="전환">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "transitions", label: "전환", order: 50, Component: TransitionsTab };
export default tab;
