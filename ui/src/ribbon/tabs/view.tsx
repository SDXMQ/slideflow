import { invoke } from "@tauri-apps/api/core";
import {
  AppWindow,
  BookOpen,
  FileSpreadsheet,
  Grid3x3,
  LayoutGrid,
  Layers,
  ListTree,
  Magnet,
  Maximize,
  NotebookPen,
  NotebookTabs,
  PanelRight,
  PanelsTopLeft,
  RectangleHorizontal,
  Ruler,
  StickyNote,
  ZoomIn,
} from "lucide-react";
import { hasBackend } from "../../ipc.ts";
import { editor, useEditor, type ViewMode } from "../../editor/store.ts";
import { isVisibleIn } from "../../editor/mode.ts";
import { useOutline } from "../../editor/outline.ts";
import { ModeSwitch } from "../../shell/ModeSwitch.tsx";
import { panes } from "../../panes/registry.ts";
import { MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

const ZOOMS = [0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.5, 2, 3, 4];

/** 보기 탭: 화면 모드(프레젠테이션/프론트엔드), 프레젠테이션 보기 전환, 표시(눈금자·눈금선·안내선·노트), 확대/축소, 작업 창 */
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
          <span className="rb-hint">{mode === "presentation" ? "슬라이드 제작·발표 기능이 모두 보입니다" : "프레젠테이션 기능 + 코드 단위 웹 개발 기능"}</span>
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
        {viewBtn("notesPage", StickyNote, "노트 페이지")}
        {viewBtn("reading", BookOpen, "읽기용 보기")}
      </RibbonGroup>

      <RibbonGroup label="마스터 보기">
        {viewBtn("master", PanelsTopLeft, "슬라이드 마스터")}
        {viewBtn("handoutMaster", FileSpreadsheet, "유인물 마스터")}
        {viewBtn("notesMaster", NotebookTabs, "노트 마스터")}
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
          // 한 열에 세 개까지만 들어가므로 열을 나눈다
          Array.from({ length: Math.ceil(paneList.length / 3) }, (_, col) => (
            <RibbonStack key={col}>
              {paneList.slice(col * 3, col * 3 + 3).map((p) => (
                <RibbonButton key={p.id} icon={PanelRight} label={p.title} active={rightPane === p.id} onClick={() => toggleRightPane(p.id)} />
              ))}
            </RibbonStack>
          ))
        )}
      </RibbonGroup>

      <RibbonGroup label="창">
        <RibbonButton
          size="large"
          icon={AppWindow}
          label="새 창"
          title="같은 프레젠테이션을 다른 창에서 열어 나란히 편집합니다"
          disabled={!hasBackend}
          onClick={() => void invoke("open_new_window").catch((e) => editor().setError(String(e)))}
        />
        <RibbonStack>
          <RibbonButton
            icon={Layers}
            label="모두 정렬"
            title="열려 있는 창들을 화면에 나란히 배치합니다"
            disabled={!hasBackend}
            onClick={() => void invoke("arrange_windows", { mode: "tile" }).catch((e) => editor().setError(String(e)))}
          />
          <RibbonButton
            icon={PanelsTopLeft}
            label="계단식"
            title="열려 있는 창들을 계단식으로 겹쳐 배치합니다"
            disabled={!hasBackend}
            onClick={() => void invoke("arrange_windows", { mode: "cascade" }).catch((e) => editor().setError(String(e)))}
          />
        </RibbonStack>
      </RibbonGroup>
    </>
  );
}

const tab: RibbonTabDef = { id: "view", label: "보기", order: 80, Component: ViewTab };
export default tab;
