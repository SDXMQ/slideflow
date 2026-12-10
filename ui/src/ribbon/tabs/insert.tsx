import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 삽입 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function InsertTab() {
  return (
    <RibbonGroup label="삽입">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "insert", label: "삽입", order: 20, Component: InsertTab };
export default tab;
