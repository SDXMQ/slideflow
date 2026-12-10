import { BookOpen, Grid3x3, LayoutGrid, Magnet, Maximize, NotebookPen, PanelRight, RectangleHorizontal, Ruler, ZoomIn } from "lucide-react";
import { useEditor, type ViewMode } from "../../editor/store.ts";
import { panes } from "../../panes/registry.ts";
import { MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

const ZOOMS = [0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.5, 2, 3, 4];

/** 보기 탭: 프레젠테이션 보기 전환, 표시(눈금자·눈금선·안내선·노트), 확대/축소, 작업 창 */
function ViewTab() {
  const view = useEditor((s) => s.view);
  const setView = useEditor((s) => s.setView);
  const showRuler = useEditor((s) => s.showRuler);
  const showGrid = useEditor((s) => s.showGrid);
  const showGuides = useEditor((s) => s.showGuides);
  const showNotes = useEditor((s) => s.showNotes);
  const toggle = useEditor((s) => s.toggle);
  const zoom = useEditor((s) => s.zoom);
  const scale = useEditor((s) => s.effectiveScale);
  const setZoom = useEditor((s) => s.setZoom);
  const rightPane = useEditor((s) => s.rightPane);
  const toggleRightPane = useEditor((s) => s.toggleRightPane);
  const paneList = Object.values(panes);

  const viewBtn = (mode: ViewMode, icon: typeof BookOpen, label: string) => (
    <RibbonButton size="large" icon={icon} label={label} active={view === mode} onClick={() => setView(mode)} />
  );

  return (
    <>
      <RibbonGroup label="프레젠테이션 보기">
        {viewBtn("normal", RectangleHorizontal, "기본")}
        {viewBtn("sorter", LayoutGrid, "여러 슬라이드")}
        {viewBtn("reading", BookOpen, "읽기용 보기")}
      </RibbonGroup>

      <RibbonGroup label="표시">
        <RibbonStack>
          <RibbonButton icon={Ruler} label="눈금자" active={showRuler} onClick={() => toggle("showRuler")} />
          <RibbonButton icon={Grid3x3} label="눈금선" active={showGrid} onClick={() => toggle("showGrid")} />
          <RibbonButton icon={Magnet} label="스마트 안내선" active={showGuides} onClick={() => toggle("showGuides")} title="이동할 때 다른 개체·슬라이드 가장자리에 맞춥니다 (Alt: 일시 해제)" />
        </RibbonStack>
        <RibbonStack>
          <RibbonButton icon={NotebookPen} label="노트" active={showNotes} onClick={() => toggle("showNotes")} />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="확대/축소">
        <RibbonDropdown size="large" icon={ZoomIn} label="확대/축소" title={`현재 ${Math.round(scale * 100)}%`}>
          {(close) => (
            <>
              {ZOOMS.map((z) => (
                <MenuItem
                  key={z}
                  label={`${Math.round(z * 100)}%`}
                  checked={zoom !== "fit" && Math.abs(zoom - z) < 0.005}
                  onClick={() => {
                    close();
                    setZoom(z);
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
        <RibbonButton size="large" icon={Maximize} label="창에 맞춤" active={zoom === "fit"} onClick={() => setZoom("fit")} />
      </RibbonGroup>

      <RibbonGroup label="작업 창">
        {paneList.length === 0 ? (
          <span className="placeholder">등록된 작업 창 없음</span>
        ) : (
          <RibbonStack>
            {paneList.map((p) => (
              <RibbonButton key={p.id} icon={PanelRight} label={p.title} active={rightPane === p.id} onClick={() => toggleRightPane(p.id)} />
            ))}
          </RibbonStack>
        )}
      </RibbonGroup>
    </>
  );
}

const tab: RibbonTabDef = { id: "view", label: "보기", order: 80, Component: ViewTab };
export default tab;
