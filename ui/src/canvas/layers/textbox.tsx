import { useEffect, useRef, useState } from "react";
import { editor, useEditor } from "../../editor/store.ts";
import { insertTextBox } from "../../editor/insert.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

/** 텍스트 상자 그리기 도구 (tool === "textbox"). 클릭이면 기본 크기, 드래그면 그 크기로 삽입. Esc 취소 */
function TextBoxLayer({ toStage }: CanvasLayerProps) {
  const tool = useEditor((s) => s.tool);
  const [rect, setRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef<typeof rect>(null);

  useEffect(() => {
    if (tool !== "textbox") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && editor().setTool("select");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool]);

  if (tool !== "textbox") return null;

  const finish = async () => {
    const r = drag.current;
    drag.current = null;
    setRect(null);
    if (!r) return;
    const x = Math.min(r.x0, r.x1);
    const y = Math.min(r.y0, r.y1);
    const w = Math.abs(r.x1 - r.x0);
    const h = Math.abs(r.y1 - r.y0);
    const frame = w < 8 && h < 8 ? { x: r.x0, y: r.y0, w: 600, h: 120, rotation: 0 } : { x, y, w: Math.max(w, 40), h: Math.max(h, 40), rotation: 0 };
    editor().setTool("select");
    await insertTextBox({ x: Math.round(frame.x), y: Math.round(frame.y), w: Math.round(frame.w), h: Math.round(frame.h), rotation: 0 });
  };

  const box = rect && {
    left: Math.min(rect.x0, rect.x1),
    top: Math.min(rect.y0, rect.y1),
    width: Math.abs(rect.x1 - rect.x0),
    height: Math.abs(rect.y1 - rect.y0),
  };

  return (
    <div
      className="ins-draw-layer"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const p = toStage(e.clientX, e.clientY);
        drag.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
        setRect(drag.current);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const p = toStage(e.clientX, e.clientY);
        drag.current = { ...drag.current, x1: p.x, y1: p.y };
        setRect(drag.current);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        void finish();
      }}
      onPointerCancel={() => {
        drag.current = null;
        setRect(null);
      }}
    >
      {box && <div className="ins-draw-rect" style={box} />}
    </div>
  );
}

const layer: CanvasLayerDef = { id: "insert-textbox", order: 150, Component: TextBoxLayer };
export default layer;
