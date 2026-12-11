import { BookOpen, Grid3x3, ListTree, PanelsTopLeft, LayoutGrid, Magnet, Maximize, NotebookPen, PanelRight, RectangleHorizontal, Ruler, ZoomIn } from "lucide-react";
import { Advanced, isVisibleIn } from "../../editor/mode.ts";
import { useEditor, type ViewMode } from "../../editor/store.ts";
import { useOutline } from "../../editor/outline.ts";
import { ModeSwitch } from "../../shell/ModeSwitch.tsx";
import { panes } from "../../panes/registry.ts";
import { MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

const ZOOMS = [0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.5, 2, 3, 4];

/** 보기 탭: 화면 모드(쉬운/고급), 프레젠테이션 보기 전환, 표시(눈금자·눈금선·안내선·노트), 확대/축소, 작업 창 */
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
  const mode = useEditor((s) => s.mode);
  const paneList = Object.values(panes).filter((p) => isVisibleIn(mode, p.level));

  const outline = useOutline((s) => s.open);
  // 개요 보기는 기본 보기의 왼쪽 창만 바꾼다 (view 는 normal 그대로)
  const viewBtn = (mode: ViewMode, icon: typeof BookOpen, label: string) => (
    <RibbonButton
      size="large"
      icon={icon}
      label={label}
      active={view === mode && !(mode === "normal" && outline)}
      onClick={() => {
        useOutline.getState().setOpen(false);
        setView(mode);
      }}
    />
  );

  return (
    <>
      <RibbonGroup label="화면 모드">
        <RibbonStack>
          <ModeSwitch variant="ribbon" />
          <span className="rb-hint">{mode === "easy" ? "자주 쓰는 기능만 보입니다" : "모든 기능과 세부 속성이 보입니다"}</span>
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="프레젠테이션 보기">
        {viewBtn("normal", RectangleHorizontal, "기본")}
        <RibbonButton
          size="large"
          icon={ListTree}
          label="개요 보기"
          active={view === "normal" && outline}
          title="슬라이드 제목과 본문을 글 개요로 보고 고칩니다 (Tab 수준 내리기, Shift+Tab 올리기, 제목에서 Enter 새 슬라이드)"
          onClick={() => {
            setView("normal");
            useOutline.getState().setOpen(true);
          }}
        />
        {viewBtn("sorter", LayoutGrid, "여러 슬라이드")}
        {viewBtn("reading", BookOpen, "읽기용 보기")}
      </RibbonGroup>

      <RibbonGroup label="마스터 보기">
        {viewBtn("master", PanelsTopLeft, "슬라이드 마스터")}
      </RibbonGroup>

      <RibbonGroup label="표시">
        <RibbonStack>
          <Advanced>
            <RibbonButton icon={Ruler} label="눈금자" active={showRuler} onClick={() => toggle("showRuler")} />
            <RibbonButton icon={Grid3x3} label="눈금선" active={showGrid} onClick={() => toggle("showGrid")} />
          </Advanced>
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
