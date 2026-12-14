import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { currentSlide, editor, useEditor } from "../../editor/store.ts";
import { currentRange, editTable, tableOp, useTableEdit } from "../../editor/objects.ts";
import { anchors, covering, ownerOf } from "../../editor/tableSpans.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";
import { tableCellMenu, useCanvasMenu } from "../contextMenus.tsx";

/**
 * 표 칸 편집 (표를 두 번 클릭). 렌더본을 숨기고 같은 자리에 칸마다 입력 칸을 띄운다.
 * Tab/Shift+Tab 다음·이전 칸 (마지막 칸에서 Tab 은 행 추가), Esc 또는 표 밖을 누르면 끝.
 * 열 경계를 끌면 열 너비가 바뀐다. Shift+클릭이나 칸 위로 끌기로 여러 칸을 고른다 (병합·서식용).
 */
function TableEditLayer({ scale, toStage }: CanvasLayerProps) {
  const elementId = useTableEdit((s) => s.elementId);
  const texts = useTableEdit((s) => s.texts);
  const [cr, cc] = useTableEdit((s) => s.cell);
  const rangeFrom = useTableEdit((s) => s.rangeFrom);
  const draggingRef = useRef<[number, number] | null>(null);
  const el = useEditor((s) => (elementId ? currentSlide(s)?.elements.find((e) => e.id === elementId) : undefined));
  const theme = useEditor((s) => s.doc?.theme);
  const rootRef = useRef<HTMLDivElement>(null);
  const [colDrag, setColDrag] = useState<number[] | null>(null);

  // 다른 슬라이드로 가거나 요소가 사라지면 끝
  useEffect(() => {
    if (elementId && !el) useTableEdit.setState({ elementId: null, texts: null });
  }, [elementId, el]);

  // 렌더본 숨기기
  const slideHtml = useEditor((s) => (s.currentSlideId ? s.slideHtml[s.currentSlideId] : ""));
  useLayoutEffect(() => {
    if (!elementId) return;
    const node = document.querySelector<HTMLElement>(`.slide-render [data-el-id="${CSS.escape(elementId)}"]`);
    if (node) node.style.visibility = "hidden";
    return () => {
      if (node) node.style.visibility = "";
    };
  }, [elementId, slideHtml]);

  // 표 밖 누르면 끝 (리본·팝오버는 제외: 표 명령을 쓰는 중)
  useEffect(() => {
    if (!elementId) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || rootRef.current?.contains(t) || t.closest(".ribbon, .popover, .tabbar, .right-pane, .fp-list")) return;
      void useTableEdit.getState().stop();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [elementId]);

  // 현재 칸에 포커스
  useEffect(() => {
    rootRef.current?.querySelector<HTMLTextAreaElement>(`textarea[data-cell="${cr},${cc}"]`)?.focus();
  }, [cr, cc, elementId, texts?.length, texts?.[0]?.length]);

  if (!elementId || !el || el.content.type !== "table" || !texts) return null;
  const t = el.content;
  const f = el.frame;
  const columns = colDrag ?? t.columns;
  const colSum = columns.reduce((a, b) => a + b, 0);
  const rowSum = t.rows.reduce((a, r) => a + r.height, 0);
  const accent = t.accent ?? theme?.colors[1] ?? "#2563eb";
  const textColor = t.textColor ?? "#1f2937";
  const border = t.borderColor ?? "rgba(0,0,0,0.16)";

  const owner = covering(t);
  const visible = anchors(t, owner);
  const range = rangeFrom ? currentRange(t) : null;
  const inRange = (r: number, c: number) => !!range && r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1;

  const go = (r: number, c: number) => useTableEdit.getState().setCell([r, c]);
  const onKey = (e: React.KeyboardEvent, r: number, c: number) => {
    if (e.key === "Escape") {
      e.preventDefault();
      void useTableEdit.getState().stop();
    } else if (e.key === "Tab") {
      e.preventDefault();
      // 보이는 칸 순서대로 (병합으로 가려진 칸은 건너뜀)
      const i = visible.findIndex((v) => v.r === r && v.c === c) + (e.shiftKey ? -1 : 1);
      if (i < 0) return;
      if (i >= visible.length) {
        go(r, c);
        const last = t.rows.length;
        void editTable((x) => tableOp(x, "rowBelow")).then(() => go(last, 0));
        return;
      }
      go(visible[i].r, visible[i].c);
    }
  };
  const onCellDown = (e: React.PointerEvent, r: number, c: number) => {
    if (e.button !== 0) return;
    const st = useTableEdit.getState();
    if (e.shiftKey) {
      e.preventDefault();
      st.setRange(st.rangeFrom ?? st.cell, [r, c]);
    } else {
      draggingRef.current = [r, c];
      if (st.rangeFrom) st.setCell([r, c]);
    }
  };
  const onCellEnter = (e: React.PointerEvent, r: number, c: number) => {
    const from = draggingRef.current;
    if (!from || !(e.buttons & 1)) return;
    if (from[0] === r && from[1] === c) return;
    useTableEdit.getState().setRange(from, [r, c]);
  };

  const startColDrag = (e: React.PointerEvent, i: number) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = toStage(e.clientX, e.clientY).x;
    const start = t.columns.slice();
    const sum = start.reduce((a, b) => a + b, 0);
    const pxPer = f.w / sum;
    let cur = start;
    const move = (ev: PointerEvent) => {
      const dx = (toStage(ev.clientX, ev.clientY).x - x0) / pxPer;
      const min = sum * 0.04;
      const d = Math.max(min - start[i], Math.min(start[i + 1] - min, dx));
      cur = start.slice();
      cur[i] = start[i] + d;
      cur[i + 1] = start[i + 1] - d;
      setColDrag(cur);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setColDrag(null);
      void editTable((x) => (x.columns = cur.map((v) => Math.round(v * 1000) / 1000)));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const box: CSSProperties = {
    position: "absolute",
    left: f.x,
    top: f.y,
    width: f.w,
    height: f.h,
    transform: f.rotation ? `rotate(${f.rotation}deg)` : undefined,
    display: "grid",
    gridTemplateColumns: columns.map((w) => `${(w / colSum) * 100}%`).join(" "),
    gridTemplateRows: t.rows.map((r) => `${(r.height / rowSum) * 100}%`).join(" "),
    fontSize: t.fontSize,
    color: textColor,
    zIndex: 150,
    pointerEvents: "auto",
  };

  let x = 0;
  const dividers = columns.slice(0, -1).map((w, i) => {
    x += w;
    return (
      <div
        key={i}
        className="tbl-col-handle"
        style={{
          left: `calc(${(x / colSum) * 100}% - ${4 / scale}px)`,
          width: 8 / scale,
        }}
        onPointerDown={(e) => startColDrag(e, i)}
      />
    );
  });

  return (
    <div
      ref={rootRef}
      className="tbl-edit"
      style={box}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={() => (draggingRef.current = null)}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {visible.map(({ r, c, cs, rs }) => {
        const cell = t.rows[r].cells[c];
        const header = t.headerRow && r === 0;
        const banded = t.bandedRows && !header && (r - (t.headerRow ? 1 : 0)) % 2 === 0;
        const bg = cell.fill ?? (header ? accent : `color-mix(in srgb, ${accent} ${banded ? 20 : 6}%, #fff)`);
        return (
          <textarea
            key={`${r},${c}`}
            data-cell={`${r},${c}`}
            className={`tbl-cell${r === cr && c === cc ? " is-current" : ""}${inRange(r, c) ? " is-range" : ""}`}
            value={texts[r]?.[c] ?? ""}
            spellCheck={false}
            style={{
              background: bg,
              color: cell.color ?? (header && !cell.fill ? "#fff" : undefined),
              fontWeight: cell.bold || header || (t.firstColumn && c === 0) ? 700 : 400,
              fontStyle: cell.italic ? "italic" : undefined,
              textAlign: cell.align,
              borderColor: border,
              outlineWidth: 2 / scale,
              gridColumn: `${c + 1} / span ${cs}`,
              gridRow: `${r + 1} / span ${rs}`,
            }}
            onPointerDown={(e) => onCellDown(e, r, c)}
            onPointerEnter={(e) => onCellEnter(e, r, c)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!inRange(r, c) && (r !== cr || c !== cc)) go(r, c);
              useCanvasMenu.getState().open({ x: e.clientX, y: e.clientY, items: tableCellMenu(el) });
            }}
            onFocus={() => (r !== cr || c !== cc) && !useTableEdit.getState().rangeFrom && go(r, c)}
            onChange={(e) => useTableEdit.getState().setText(r, c, e.target.value)}
            onKeyDown={(e) => onKey(e, r, c)}
          />
        );
      })}
      {dividers}
    </div>
  );
}

/** 표를 두 번 클릭했을 때 캔버스가 부른다: 누른 자리의 칸에서 편집 시작 */
export function startTableEditAt(elementId: string, stagePoint: { x: number; y: number }) {
  const el = currentSlide()?.elements.find((e) => e.id === elementId);
  if (!el || el.content.type !== "table") return;
  const t = el.content;
  const f = el.frame;
  const pick = (sizes: number[], pos: number) => {
    const sum = sizes.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (let i = 0; i < sizes.length; i++) {
      acc += sizes[i] / sum;
      if (pos < acc) return i;
    }
    return sizes.length - 1;
  };
  const r = pick(
    t.rows.map((x) => x.height),
    (stagePoint.y - f.y) / f.h,
  );
  const c = pick(t.columns, (stagePoint.x - f.x) / f.w);
  editor().setSelection([elementId]);
  useTableEdit.getState().start(elementId, ownerOf(t, [r, c]));
}

const layer: CanvasLayerDef = {
  id: "table-edit",
  order: 120,
  Component: TableEditLayer,
};
export default layer;
