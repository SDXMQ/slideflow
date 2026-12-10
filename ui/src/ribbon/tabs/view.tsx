import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 보기 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function ViewTab() {
  return (
    <RibbonGroup label="보기">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "view", label: "보기", order: 80, Component: ViewTab };
export default tab;
