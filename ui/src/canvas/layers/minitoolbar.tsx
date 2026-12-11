import { useEffect, useReducer, useState } from "react";
import { AArrowDown, AArrowUp, AlignCenter, AlignLeft, AlignRight, Baseline, Bold, Italic, Paintbrush, Underline } from "lucide-react";
import { toggleRunMark, updateSelectedRuns, updateSelectedText } from "../../editor/actions.ts";
import { registerFont } from "../../design/fonts.ts";
import { useEditor, useSelectedElements } from "../../editor/store.ts";
import type { Run, TextAlign } from "../../model.ts";
import { ColorDropdown, RibbonButton, RibbonSelect } from "../../ribbon/components.tsx";
import { FontPicker } from "../../ribbon/tabs/home/fontPicker.tsx";
import { toggleFormatPainter } from "../../ribbon/tabs/home.tsx";
import { boundsOf } from "../geometry.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";
import "./minitoolbar.css";

const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 54, 60, 72, 88, 96, 120, 144];
const DEFAULT_SIZE = 32;
const NO_COLORS: string[] = [];
/** 툴바 높이(화면 px), 선택 상자와 띄울 거리 (회전 손잡이를 가리지 않게) */
const BAR_H = 40;
const GAP = 40;

/**
 * 미니 도구 모음: 텍스트 개체를 고르면 그 위에 뜨는 작은 서식 줄
 * (글꼴·크기·크게/작게·굵게·기울임·밑줄·글꼴 색·맞춤·서식 복사).
 * 스테이지 좌표에 그리되 배율을 되돌려 화면에서는 늘 같은 크기로 보인다.
 * 끌어서 옮기는 동안에는 숨는다.
 */
function MiniToolbarLayer({ scale }: CanvasLayerProps) {
  const sel = useSelectedElements();
  const tool = useEditor((s) => s.tool);
  const theme = useEditor((s) => s.doc?.theme.colors ?? NO_COLORS);
  const bodyFont = useEditor((s) => s.doc?.theme.fonts.body.family);
  const [dragging, setDragging] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const selKey = sel.map((e) => e.id).join(",");

  // 캔버스를 누르고 있는 동안(이동·크기 조절) 숨긴다
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest(".mini-toolbar, .popover, .fp-list")) return;
      if (t?.closest(".canvas-viewport, .canvas-stage, .canvas-inner")) setDragging(true);
    };
    const up = () => setDragging(false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
    };
  }, []);

  // 새로 고르면 다시 보이고, Esc 로 닫는다
  useEffect(() => setHidden(false), [selKey]);

  const texts = sel.filter((e) => e.content.type === "text");
  if (tool !== "select" || !texts.length || dragging || hidden) return null;

  const run: Run | undefined = texts[0].content.type === "text" ? texts[0].content.paragraphs[0]?.runs[0] : undefined;
  const para = texts[0].content.type === "text" ? texts[0].content.paragraphs[0] : undefined;
  const allRuns = (pred: (r: Run) => boolean) => texts.every((t) => t.content.type === "text" && t.content.paragraphs.every((p) => p.runs.every(pred)));
  const setSize = (v: number) => Number.isFinite(v) && v > 0 && updateSelectedRuns((r) => (r.size = Math.min(800, v)));
  const stepSize = (dir: 1 | -1) =>
    updateSelectedRuns((r) => {
      const cur = r.size ?? DEFAULT_SIZE;
      r.size = dir > 0 ? (SIZES.find((s) => s > cur) ?? cur + 12) : ([...SIZES].reverse().find((s) => s < cur) ?? Math.max(1, cur - 2));
    });
  const setAlign = (align: TextAlign) => updateSelectedText((t) => t.paragraphs.forEach((p) => (p.align = align)));

  const box = boundsOf(sel.map((e) => e.frame));
  const cx = box.x + box.w / 2;
  const roomAbove = box.y * scale > BAR_H + GAP;
  const anchorY = roomAbove ? box.y - GAP / scale : box.y + box.h + GAP / scale;

  return (
    <div className="mini-toolbar-anchor" style={{ left: cx, top: anchorY, transform: `scale(${1 / scale})` }}>
      <div
        className={`mini-toolbar${roomAbove ? " is-above" : " is-below"}`}
        role="toolbar"
        aria-label="미니 도구 모음"
        // 텍스트 편집 중이면 글자 선택이 풀리지 않게 초점을 뺏지 않는다 (입력 칸은 예외)
        onMouseDown={(e) => {
          const t = e.target as HTMLElement;
          if (!t.closest("input, select, textarea")) e.preventDefault();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") setHidden(true);
        }}
      >
        <div className="mini-row">
          <FontPicker width={130} value={run?.font ?? bodyFont ?? "Pretendard"} onPick={(name) => void registerFont(name).then(() => updateSelectedRuns((r) => (r.font = name)))} />
          <RibbonSelect width={52} title="글꼴 크기" editable value={String(run?.size ?? DEFAULT_SIZE)} options={SIZES.map((s) => ({ value: String(s) }))} onChange={(v) => setSize(Number(v))} />
          <RibbonButton size="icon" icon={AArrowUp} label="글꼴 크기 크게" onClick={() => stepSize(1)} />
          <RibbonButton size="icon" icon={AArrowDown} label="글꼴 크기 작게" onClick={() => stepSize(-1)} />
          <span className="mini-sep" />
          <RibbonButton size="icon" icon={Bold} label="굵게 (Ctrl+B)" active={allRuns((r) => !!r.bold)} onClick={() => toggleRunMark("bold")} />
          <RibbonButton size="icon" icon={Italic} label="기울임꼴 (Ctrl+I)" active={allRuns((r) => !!r.italic)} onClick={() => toggleRunMark("italic")} />
          <RibbonButton size="icon" icon={Underline} label="밑줄 (Ctrl+U)" active={allRuns((r) => !!r.underline)} onClick={() => toggleRunMark("underline")} />
          <ColorDropdown
            icon={Baseline}
            label="글꼴 색"
            color={run?.color ?? "#111827"}
            themeColors={theme}
            allowNone
            noneLabel="자동"
            onPick={(c) =>
              updateSelectedRuns((r) => {
                if (c) r.color = c;
                else delete r.color;
              })
            }
          />
          <span className="mini-sep" />
          <RibbonButton size="icon" icon={AlignLeft} label="왼쪽 맞춤" active={para?.align === "left"} onClick={() => setAlign("left")} />
          <RibbonButton size="icon" icon={AlignCenter} label="가운데 맞춤" active={para?.align === "center"} onClick={() => setAlign("center")} />
          <RibbonButton size="icon" icon={AlignRight} label="오른쪽 맞춤" active={para?.align === "right"} onClick={() => setAlign("right")} />
          <span className="mini-sep" />
          <RibbonButton
            size="icon"
            icon={Paintbrush}
            label="서식 복사"
            title="서식 복사 (두 번 누르면 계속 적용)"
            active={document.body.classList.contains("format-painter")}
            onClick={() => toggleFormatPainter(sel[0], rerender)}
          />
        </div>
      </div>
    </div>
  );
}

const layer: CanvasLayerDef = { id: "mini-toolbar", order: 150, Component: MiniToolbarLayer };
export default layer;
