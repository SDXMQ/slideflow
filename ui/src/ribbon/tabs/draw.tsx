import { useState } from "react";
import { Eraser, Highlighter, Lasso, MessageSquarePlus, MessagesSquare, MousePointer2, Pen, PenLine, PenTool, Ruler, Shapes, Sigma, type LucideIcon } from "lucide-react";
import { editor, useEditor } from "../../editor/store.ts";
import { InkEquationDialog } from "../../ink/InkEquationDialog.tsx";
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
  const inkToShape = useInk((s) => s.inkToShape);
  const rulerVisible = useInk((s) => s.ruler.visible);
  const themeColors = useEditor((s) => s.doc?.theme.colors);
  const memoPaneOpen = useEditor((s) => s.rightPane === "memos");
  const [eqOpen, setEqOpen] = useState(false);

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
      <RibbonGroup label="스텐실">
        <RibbonButton
          size="large"
          icon={Ruler}
          label="눈금자"
          title="그리기 눈금자를 켜고 가장자리를 따라 직선을 긋거나 휠·핸들로 각도를 맞춥니다"
          active={rulerVisible}
          onClick={() => useInk.getState().toggleRuler()}
        />
      </RibbonGroup>
      <RibbonGroup label="변환">
        <RibbonButton
          size="large"
          icon={Shapes}
          label="잉크를 도형으로"
          title="켜고 펜으로 선·원·사각형·삼각형·마름모를 그리면 도형으로 자동 변환합니다"
          active={inkToShape}
          onClick={() => useInk.getState().setInkToShape(!inkToShape)}
        />
        <RibbonButton
          size="large"
          icon={Sigma}
          label="잉크를 수식으로"
          title="선택한 잉크나 손글씨를 LaTeX 수식 개체로 바꿉니다"
          onClick={() => setEqOpen(true)}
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
      {eqOpen && <InkEquationDialog onClose={() => setEqOpen(false)} />}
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

const tab: RibbonTabDef = { id: "draw", label: "그리기", order: 30, Component: DrawTab };
export default tab;
