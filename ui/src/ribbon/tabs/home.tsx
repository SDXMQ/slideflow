import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 홈 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function HomeTab() {
  return (
    <RibbonGroup label="홈">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "home", label: "홈", order: 10, Component: HomeTab };
export default tab;
