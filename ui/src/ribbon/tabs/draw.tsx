import { Eraser, Highlighter, Lasso, MessageSquarePlus, MessagesSquare, MousePointer2, Pen, PenLine, PenTool, type LucideIcon } from "lucide-react";
import { editor, useEditor } from "../../editor/store.ts";
import { HIGHLIGHTER_WIDTHS, PEN_WIDTHS, useInk, type PenPreset } from "../../ink/state.ts";
import { openNewMemo } from "../../panes/memos.tsx";
import { ColorPalette, MenuHeader, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 그리기 탭: 선택·지우개·올가미, 펜 3종 + 형광펜 (각각 색·두께 드롭다운), 메모 */
function DrawTab() {
  const tool = useEditor((s) => s.tool);
  const setTool = (t: string) => editor().setTool(t);
  const pens = useInk((s) => s.pens);
  const activePen = useInk((s) => s.activePen);
  const hl = useInk((s) => s.highlighter);
  const themeColors = useEditor((s) => s.doc?.theme.colors);
  const memoPaneOpen = useEditor((s) => s.rightPane === "memos");

  return (
    <>
      <RibbonGroup label="그리기 도구">
        <RibbonButton size="large" icon={MousePointer2} label="선택" active={tool === "select"} onClick={() => setTool("select")} />
        <RibbonButton
          size="large"
          icon={Eraser}
          label="지우개"
          title="지우개: 획을 누르거나 문질러 지웁니다"
          active={tool === "eraser"}
          onClick={() => setTool("eraser")}
        />
        <RibbonButton
          size="large"
          icon={Lasso}
          label="올가미 선택"
          title="올가미 선택: 둘러싼 잉크를 선택합니다"
          active={tool === "lasso"}
          onClick={() => setTool("lasso")}
        />
        {pens.map((p, i) => (
          <PenButton
            key={i}
            icon={PEN_ICONS[i] ?? Pen}
            label={`펜 ${i + 1}`}
            pen={p}
            widths={PEN_WIDTHS}
            themeColors={themeColors}
            active={tool === "pen" && activePen === i}
            onSelect={() => {
              useInk.getState().setActivePen(i);
              setTool("pen");
            }}
            onChange={(patch) => {
              useInk.getState().setPen(i, patch);
              useInk.getState().setActivePen(i);
              setTool("pen");
            }}
          />
        ))}
        <PenButton
          icon={Highlighter}
          label="형광펜"
          pen={hl}
          widths={HIGHLIGHTER_WIDTHS}
          themeColors={themeColors}
          active={tool === "highlighter"}
          onSelect={() => setTool("highlighter")}
          onChange={(patch) => {
            useInk.getState().setHighlighter(patch);
            setTool("highlighter");
          }}
        />
      </RibbonGroup>
      <RibbonGroup label="메모">
        <RibbonButton
          size="large"
          icon={MessageSquarePlus}
          label="새 메모"
          title="새 메모: 슬라이드에는 보이지 않고 내보낸 HTML 소스에 주석으로 남습니다"
          onClick={openNewMemo}
        />
        <RibbonButton
          size="large"
          icon={MessagesSquare}
          label="메모 창"
          active={memoPaneOpen}
          onClick={() => editor().toggleRightPane("memos")}
        />
      </RibbonGroup>
    </>
  );
}

const PEN_ICONS: LucideIcon[] = [Pen, PenLine, PenTool];

/** 펜 버튼: 왼쪽 클릭 = 펜 선택, 화살표 = 색·두께 */
function PenButton({
  icon,
  label,
  pen,
  widths,
  themeColors,
  active,
  onSelect,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  pen: PenPreset;
  widths: number[];
  themeColors?: string[];
  active: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<PenPreset>) => void;
}) {
  return (
    <RibbonDropdown
      size="large"
      split
      icon={icon}
      label={label}
      title={`${label} (${pen.width}px)`}
      colorBar={pen.color}
      active={active}
      onClick={onSelect}
    >
      {(close) => (
        <div className="ink-pen-menu">
          <MenuHeader>두께</MenuHeader>
          {widths.map((w) => (
            <button
              key={w}
              type="button"
              className={`menu-item${w === pen.width ? " is-checked" : ""}`}
              onClick={() => {
                onChange({ width: w });
                close();
              }}
            >
              <span className="menu-icon" />
              <span className="ink-width-sample" style={{ height: Math.min(w, 16), background: pen.color }} />
              <span className="menu-hint">{w}px</span>
            </button>
          ))}
          <MenuSeparator />
          <ColorPalette
            themeColors={themeColors}
            onPick={(c) => {
              if (c) onChange({ color: c });
              close();
            }}
          />
        </div>
      )}
    </RibbonDropdown>
  );
}

const tab: RibbonTabDef = { id: "draw", label: "그리기", order: 30, level: "advanced", Component: DrawTab };
export default tab;
