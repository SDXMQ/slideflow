import { useEffect, useRef, useState } from "react";
import { editor, useEditor, useSelectedElements } from "../../editor/store.ts";
import { hasBackend } from "../../ipc.ts";
import type { Content } from "../../model.ts";
import { CSS_SHAPES, dragValues, handlePos, shapeGeom, type ShapeGeom, type ShapePart } from "../../shapes/catalog.ts";
import { rotate } from "../geometry.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

type ShapeContent = Extract<Content, { type: "shape" }>;

/** 문서가 없을 때 쓰는 고정 크기 (셀렉터가 매번 새 객체를 돌려주지 않게) */
const DEFAULT_SIZE = { width: 1920, height: 1080 };

/**
 * 도형 조절 핸들 (노란 점).
 * 도형 하나를 고르면 코어가 알려 준 핸들을 그리고, 끄는 동안은 새 윤곽을 점선으로 미리 보여 준다.
 * 손을 떼면 setContent 1회 = Undo 1단계. Shift: 각도 15° 단위. 더블클릭: 그 값만 기본값으로.
 */
function ShapeAdjustLayer({ scale, toStage }: CanvasLayerProps) {
  const tool = useEditor((s) => s.tool);
  const size = useEditor((s) => s.doc?.meta.size ?? DEFAULT_SIZE);
  const sel = useSelectedElements();
  const el = sel.length === 1 && sel[0].content.type === "shape" ? sel[0] : undefined;
  const c = el?.content as ShapeContent | undefined;
  const key = el && c ? JSON.stringify([el.id, c.shape, c.adjust ?? [], !!c.flipH, !!c.flipV, el.frame.w, el.frame.h]) : "";

  const [geom, setGeom] = useState<ShapeGeom | null>(null);
  const [drag, setDrag] = useState<{ hi: number; v: number[]; preview: ShapeGeom | null } | null>(null);
  const pending = useRef<{ busy: boolean; next: number[] | null }>({ busy: false, next: null });

  useEffect(() => {
    setGeom(null);
    setDrag(null);
    if (!el || !c || !hasBackend || CSS_SHAPES.has(c.shape)) return;
    let live = true;
    shapeGeom(c.shape, c.adjust ?? [], !!c.flipH, !!c.flipV, el.frame.w, el.frame.h)
      .then((g) => live && setGeom(g))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!el || !c || !geom || !geom.h.length || tool !== "select") return null;
  const f = el.frame;

  /** 끄는 동안 미리보기: 응답을 기다리는 중이면 마지막 값만 다시 묻는다 */
  const requestPreview = (v: number[]) => {
    const st = pending.current;
    if (st.busy) {
      st.next = v;
      return;
    }
    st.busy = true;
    shapeGeom(c.shape, v, !!c.flipH, !!c.flipV, f.w, f.h)
      .then((g) => setDrag((d) => (d ? { ...d, preview: g } : d)))
      .catch(() => {})
      .finally(() => {
        st.busy = false;
        if (st.next) {
          const n = st.next;
          st.next = null;
          requestPreview(n);
        }
      });
  };

  /** 화면 좌표 → 요소 안 좌표 (회전 되돌림) */
  const toLocal = (clientX: number, clientY: number): [number, number] => {
    const p = toStage(clientX, clientY);
    const r = rotate(p.x - (f.x + f.w / 2), p.y - (f.y + f.h / 2), -f.rotation);
    return [r.x + f.w / 2, r.y + f.h / 2];
  };

  const commit = async (v: number[]) => {
    const same = v.length === geom.v.length && v.every((x, i) => Math.abs(x - geom.v[i]) < 1e-6);
    if (same) return;
    await editor().apply({ type: "setContent", elementId: el.id, content: { ...c, adjust: v } });
  };

  const values = drag?.v ?? geom.v;
  const shown = drag?.preview ?? null;
  const flip = c.flipH || c.flipV ? `translate(${c.flipH ? f.w : 0} ${c.flipV ? f.h : 0}) scale(${c.flipH ? -1 : 1} ${c.flipV ? -1 : 1})` : undefined;
  const r = 6 / scale;

  return (
    <div className="sa-layer">
      <svg className="sa-svg" viewBox={`0 0 ${size.width} ${size.height}`}>
        <g transform={`translate(${f.x} ${f.y}) rotate(${f.rotation} ${f.w / 2} ${f.h / 2})`}>
          {shown && (
            <g transform={flip} className="sa-preview">
              {shown.parts.map((p: ShapePart, i) => (
                <path key={i} d={p.d} strokeWidth={1.5 / scale} strokeDasharray={`${5 / scale} ${4 / scale}`} />
              ))}
            </g>
          )}
          {geom.h.map((h, i) => {
            const [x, y] = handlePos((shown ?? geom).h[i] ?? h, values);
            return (
              <circle
                key={i}
                className={`sa-handle${drag?.hi === i ? " is-active" : ""}`}
                cx={x}
                cy={y}
                r={r}
                strokeWidth={1.5 / scale}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  e.preventDefault();
                  (e.target as Element).setPointerCapture(e.pointerId);
                  setDrag({ hi: i, v: geom.v, preview: null });
                }}
                onPointerMove={(e) => {
                  if (!drag || drag.hi !== i) return;
                  let v = dragValues(h, drag.v, toLocal(e.clientX, e.clientY));
                  if (e.shiftKey && h.t === "A") v = v.map((x, j) => (j === h.i ? Math.round(x / 15) * 15 : x));
                  setDrag({ ...drag, v });
                  requestPreview(v);
                }}
                onPointerUp={(e) => {
                  if (!drag || drag.hi !== i) return;
                  (e.target as Element).releasePointerCapture(e.pointerId);
                  const v = drag.v;
                  setDrag(null);
                  void commit(v);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  // 이 핸들이 움직이는 값만 기본값으로
                  const idx = h.t === "Xy" ? [h.ix, h.iy] : [h.i];
                  const adj = [...geom.v];
                  void shapeGeom(c.shape, [], false, false, f.w, f.h).then((d) => {
                    for (const j of idx) adj[j] = d.v[j];
                    return editor().apply({ type: "setContent", elementId: el.id, content: { ...c, adjust: adj } });
                  });
                }}
              >
                <title>끌어서 모양 조절 (더블클릭: 기본값)</title>
              </circle>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

const layer: CanvasLayerDef = { id: "shape-adjust", order: 160, Component: ShapeAdjustLayer };
export default layer;
