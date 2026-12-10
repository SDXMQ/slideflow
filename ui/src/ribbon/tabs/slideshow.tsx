import { RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 슬라이드 쇼 탭. 이 파일 하나만 고치면 된다 (docs/UI-API.md) */
function SlideShowTab() {
  return (
    <RibbonGroup label="슬라이드 쇼">
      <span className="placeholder">준비 중</span>
    </RibbonGroup>
  );
}

const tab: RibbonTabDef = { id: "slideshow", label: "슬라이드 쇼", order: 70, Component: SlideShowTab };
export default tab;
