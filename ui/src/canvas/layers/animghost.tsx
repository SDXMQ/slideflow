import { useRef, useState } from "react";
import { frameToTarget, targetToFrame, useAnimRec } from "../../animation/record.ts";
import { slideSequence, updateAnim, useAnimSel } from "../../animation/sequence.ts";
import { useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { Frame, MoveTarget } from "../../model.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

const DEFAULT_SIZE = { width: 1920, height: 1080 };

/**
 * 애니메이션 표·움직임을 캔버스에 보여 준다.
 * - 표의 행에 마우스를 올린 요소에 테두리
 * - "움직이기" 도착 상태를 점선 상자와 클릭 번호로 (선택 요소, 녹화 중이면 모든 요소)
 * - 인터랙션으로 처음에 숨긴 요소는 회색 점선과 "처음에 숨김"
 * - 표나 목록에서 고른 움직임은 상자를 끌어 옮기고, 모서리를 끌어 크기를 바꾼다 (직접 편집)
 */
function AnimGhostLayer({ scale, toStage }: CanvasLayerProps) {
  const slide = useCurrentSlide();
  const size = useEditor((s) => s.doc?.meta.size ?? DEFAULT_SIZE);
  const selection = useEditor((s) => s.selection);
  const hover = useAnimRec((s) => s.hoverEl);
  const recording = useAnimRec((s) => s.recording);
  const sel = useAnimSel((s) => s.sel);
  const [draft, setDraft] = useState<MoveTarget | null>(null);
  const drag = useRef<{
    mode: "move" | "size";
    x0: number;
    y0: number;
    base: Frame;
    start: Frame;
  } | null>(null);

  if (!slide) return null;
  const seq = slideSequence(slide);
  const moves = seq.filter(
    (it) => it.anim.preset === "move-to" && it.anim.to && (recording || selection.includes(it.elementId) || (sel && sel.elementId === it.elementId)),
  );
  const hovered = hover ? slide.elements.find((e) => e.id === hover) : undefined;
  const hiddenEls = slide.elements.filter((e) => e.startHidden);
  if (!moves.length && !hovered && !hiddenEls.length) return null;

  const sw = 2 / scale;
  const chains = new Map<string, [number, number][]>();
  for (const it of moves) {
    const f = it.element.frame;
    const c = chains.get(it.elementId) ?? [[f.x + f.w / 2, f.y + f.h / 2]];
    const t = it.anim.to!;
    c.push([f.x + f.w / 2 + t.x, f.y + f.h / 2 + t.y]);
    chains.set(it.elementId, c);
  }

  const onDown = (e: React.PointerEvent, mode: "move" | "size", base: Frame, t: MoveTarget) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p = toStage(e.clientX, e.clientY);
    drag.current = {
      mode,
      x0: p.x,
      y0: p.y,
      base,
      start: targetToFrame(base, t),
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDraft(t);
  };
  const onMove = (e: React.PointerEvent, t: MoveTarget) => {
    const d = drag.current;
    if (!d) return;
    const p = toStage(e.clientX, e.clientY);
    const dx = p.x - d.x0;
    const dy = p.y - d.y0;
    const f = { ...d.start };
    if (d.mode === "move") {
      f.x += dx;
      f.y += dy;
    } else {
      // 크기: 중심 고정, 끈 만큼 양쪽으로
      f.w = Math.max(8, d.start.w + dx * 2);
      f.h = Math.max(8, d.start.h + dy * 2);
      f.x = d.start.x + (d.start.w - f.w) / 2;
      f.y = d.start.y + (d.start.h - f.h) / 2;
    }
    setDraft(frameToTarget(d.base, f, t.opacity));
  };
  const onUp = async () => {
    const d = drag.current;
    drag.current = null;
    const next = draft;
    setDraft(null);
    if (!d || !next || !sel) return;
    await updateAnim({ to: next }, sel);
  };

  return (
    <div className="ag-layer">
      <svg className="ag-svg" viewBox={`0 0 ${size.width} ${size.height}`}>
        {hovered && (
          <rect
            className="ag-hover"
            x={hovered.frame.x}
            y={hovered.frame.y}
            width={hovered.frame.w}
            height={hovered.frame.h}
            strokeWidth={3 / scale}
            transform={`rotate(${hovered.frame.rotation} ${hovered.frame.x + hovered.frame.w / 2} ${hovered.frame.y + hovered.frame.h / 2})`}
          />
        )}
        {hiddenEls.map((e) => (
          <g key={e.id} className="ag-hidden" transform={`rotate(${e.frame.rotation} ${e.frame.x + e.frame.w / 2} ${e.frame.y + e.frame.h / 2})`}>
            <rect x={e.frame.x} y={e.frame.y} width={e.frame.w} height={e.frame.h} strokeWidth={sw / 2} strokeDasharray={`${3 / scale} ${3 / scale}`} />
            <text x={e.frame.x + 4 / scale} y={e.frame.y - 4 / scale} fontSize={11 / scale}>
              처음에 숨김
            </text>
          </g>
        ))}
        {[...chains.values()].map((c, i) => (
          <polyline key={i} className="ag-chain" points={c.map((p) => p.join(",")).join(" ")} strokeWidth={sw} strokeDasharray={`${6 / scale} ${5 / scale}`} />
        ))}
        {moves.map((it) => {
          const active = !!sel && sel.elementId === it.elementId && sel.index === it.index;
          const t = active && draft ? draft : it.anim.to!;
          const f = targetToFrame(it.element.frame, t);
          const cx = f.x + f.w / 2;
          const cy = f.y + f.h / 2;
          const r = 11 / scale;
          return (
            <g key={`${it.elementId}:${it.index}`} transform={`rotate(${f.rotation} ${cx} ${cy})`} className={`ag-ghost${active ? " is-active" : ""}`}>
              <rect
                x={f.x}
                y={f.y}
                width={f.w}
                height={f.h}
                strokeWidth={sw}
                strokeDasharray={`${5 / scale} ${4 / scale}`}
                onPointerDown={active ? (e) => onDown(e, "move", it.element.frame, t) : undefined}
                onPointerMove={active ? (e) => onMove(e, t) : undefined}
                onPointerUp={active ? () => void onUp() : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!active) useAnimSel.getState().setSel({ elementId: it.elementId, index: it.index });
                }}
              />
              <circle cx={f.x} cy={f.y} r={r} />
              <text x={f.x} y={f.y} fontSize={12 / scale} textAnchor="middle" dominantBaseline="central">
                {it.step || "▶"}
              </text>
              {active && (
                <rect
                  className="ag-handle"
                  x={f.x + f.w - 6 / scale}
                  y={f.y + f.h - 6 / scale}
                  width={12 / scale}
                  height={12 / scale}
                  strokeWidth={sw / 2}
                  onPointerDown={(e) => onDown(e, "size", it.element.frame, t)}
                  onPointerMove={(e) => onMove(e, t)}
                  onPointerUp={() => void onUp()}
                />
              )}
            </g>
          );
        })}
      </svg>
      {recording && (
        <div
          className="ag-rec"
          style={{
            fontSize: 12 / scale,
            padding: `${4 / scale}px ${8 / scale}px`,
            top: 8 / scale,
            left: 8 / scale,
          }}
        >
          ● 움직임 녹화 중: 요소를 끌어 놓을 때마다 다음 클릭의 움직임이 됩니다
        </div>
      )}
    </div>
  );
}

const layer: CanvasLayerDef = {
  id: "anim-ghost",
  order: 140,
  Component: AnimGhostLayer,
};
export default layer;
