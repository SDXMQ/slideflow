import { useEffect, useRef, useState } from "react";
import { editor, useEditor } from "../../editor/store.ts";
import { insertShapeAt, shapeDefaultSize, shapeOfTool } from "../../editor/insert.ts";
import type { Frame } from "../../model.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

type Drag = { x0: number; y0: number; x1: number; y1: number; shift: boolean; alt: boolean };

/**
 * 끌어서 도형 그리기 (tool === "shape:<종류>", PowerPoint 처럼).
 * 끌면 그 크기, 클릭만 하면 기본 크기. Shift: 정사각형 비율(선은 45° 단위), Alt: 가운데에서 그리기, Esc: 취소.
 * 선은 시작점에서 끝점까지 길이·각도로 만든다 (frame 회전).
 */
export function frameFromDrag(kind: string, d: Drag, def: { w: number; h: number }): Frame {
  let dx = d.x1 - d.x0;
  let dy = d.y1 - d.y0;
  const click = Math.abs(dx) < 4 && Math.abs(dy) < 4;
  if (kind === "line") {
    if (click) return { x: d.x0, y: d.y0 - def.h / 2, w: def.w, h: def.h, rotation: 0 };
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (d.shift) angle = Math.round(angle / 45) * 45;
    const len = Math.max(8, Math.hypot(dx, dy));
    const h = def.h;
    const rad = (angle * Math.PI) / 180;
    const cx = d.x0 + (Math.cos(rad) * len) / 2;
    const cy = d.y0 + (Math.sin(rad) * len) / 2;
    return { x: cx - len / 2, y: cy - h / 2, w: len, h, rotation: Math.round(angle * 10) / 10 };
  }
  if (click) return { x: d.x0 - def.w / 2, y: d.y0 - def.h / 2, w: def.w, h: def.h, rotation: 0 };
  if (d.shift) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * m;
    dy = Math.sign(dy || 1) * m;
  }
  if (d.alt) {
    return { x: d.x0 - Math.abs(dx), y: d.y0 - Math.abs(dy), w: Math.max(2, Math.abs(dx) * 2), h: Math.max(2, Math.abs(dy) * 2), rotation: 0 };
  }
  return { x: Math.min(d.x0, d.x0 + dx), y: Math.min(d.y0, d.y0 + dy), w: Math.max(2, Math.abs(dx)), h: Math.max(2, Math.abs(dy)), rotation: 0 };
}

function ShapeDrawLayer({ toStage }: CanvasLayerProps) {
  const tool = useEditor((s) => s.tool);
  const kind = shapeOfTool(tool);
  const [drag, setDrag] = useState<Drag | null>(null);
  const ref = useRef<Drag | null>(null);

  useEffect(() => {
    if (!kind) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      ref.current = null;
      setDrag(null);
      editor().setTool("select");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kind]);

  if (!kind) return null;
  const def = shapeDefaultSize(kind);

  const update = (e: React.PointerEvent) => {
    if (!ref.current) return;
    const p = toStage(e.clientX, e.clientY);
    ref.current = { ...ref.current, x1: p.x, y1: p.y, shift: e.shiftKey, alt: e.altKey };
    setDrag(ref.current);
  };

  const finish = async () => {
    const d = ref.current;
    ref.current = null;
    setDrag(null);
    if (!d) return;
    const f = frameFromDrag(kind, d, def);
    editor().setTool("select");
    await insertShapeAt(kind, { x: Math.round(f.x), y: Math.round(f.y), w: Math.round(f.w), h: Math.round(f.h), rotation: f.rotation });
  };

  const f = drag && Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) >= 4 ? frameFromDrag(kind, drag, def) : null;
  return (
    <div
      className="ins-draw-layer"
      title="끌어서 그리기 · 클릭하면 기본 크기 · Shift 비율 고정 · Alt 가운데에서 · Esc 취소"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const p = toStage(e.clientX, e.clientY);
        ref.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, shift: e.shiftKey, alt: e.altKey };
        setDrag(ref.current);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={update}
      onPointerUp={(e) => {
        e.stopPropagation();
        update(e);
        void finish();
      }}
      onPointerCancel={() => {
        ref.current = null;
        setDrag(null);
      }}
    >
      {f && (
        <div
          className={`ins-draw-rect${kind === "ellipse" ? " is-ellipse" : ""}${kind === "line" ? " is-line" : ""}`}
          style={{ left: f.x, top: f.y, width: f.w, height: kind === "line" ? 0 : f.h, marginTop: kind === "line" ? f.h / 2 : 0, transform: f.rotation ? `rotate(${f.rotation}deg)` : undefined }}
        />
      )}
    </div>
  );
}

const layer: CanvasLayerDef = { id: "insert-shape", order: 151, Component: ShapeDrawLayer };
export default layer;
