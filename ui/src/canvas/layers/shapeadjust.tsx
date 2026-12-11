import { useEffect, useRef, useState } from "react";
import { editor, useEditor, useSelectedElements } from "../../editor/store.ts";
import { hasBackend } from "../../ipc.ts";
import type { Content } from "../../model.ts";
import { CSS_SHAPES, dragValues, handlePos, patchShapeSvg, shapeGeom, shapePreviewSvg, type ShapeGeom } from "../../shapes/catalog.ts";
import { rotate } from "../geometry.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

type ShapeContent = Extract<Content, { type: "shape" }>;

/** 끄는 중인 조절점 */
interface AdjDrag {
  hi: number;
  v: number[];
  /** 끄는 동안의 핸들 위치용 기하 (코어 응답이 오면 바뀐다) */
  preview: ShapeGeom | null;
  /** 끌기 시작 전 렌더된 도형 경로 (값이 안 바뀌거나 실패하면 되돌린다) */
  saved: string | null;
}

/**
 * 도형 조절 핸들 (노란 점).
 * 도형 하나를 고르면 코어가 알려 준 핸들을 그린다.
 * - 핸들 위치는 캔버스가 넘겨 준 지금 frame(끄는 동안의 미리보기 포함)을 따른다. 기하는 저장된 크기로
 *   받고, 도형 SVG 가 `preserveAspectRatio="none"` 으로 늘어나는 것과 같게 비율로 늘려 그린다.
 * - 핸들을 끄는 동안은 코어가 그린 새 경로로 렌더된 도형을 바로 바꿔 모양이 실시간으로 따라온다.
 * 손을 떼면 setContent 1회 = Undo 1단계. Shift: 각도 15° 단위. 더블클릭: 그 값만 기본값으로.
 */
function ShapeAdjustLayer({ scale, toStage, frames, stage, renderRoot }: CanvasLayerProps) {
  const tool = useEditor((s) => s.tool);
  const sel = useSelectedElements();
  const el = sel.length === 1 && sel[0].content.type === "shape" ? sel[0] : undefined;
  const c = el?.content as ShapeContent | undefined;
  const key = el && c ? JSON.stringify([el.id, c.shape, c.adjust ?? [], !!c.flipH, !!c.flipV, el.frame.w, el.frame.h]) : "";

  /** 코어 기하와 그 기하를 받은 요소·크기 (다시 받는 동안 같은 요소면 앞의 것을 그대로 써서 깜빡이지 않게) */
  const [got, setGot] = useState<{ id: string; w: number; h: number; g: ShapeGeom } | null>(null);
  const [drag, setDrag] = useState<AdjDrag | null>(null);
  const pending = useRef<{ busy: boolean; next: number[] | null }>({ busy: false, next: null });
  /** 끄는 중인지 (늦게 온 미리보기 응답이 놓은 뒤의 DOM 을 덮지 않게) */
  const active = useRef(false);

  useEffect(() => {
    setDrag(null);
    active.current = false;
    if (!el || !c || !hasBackend || CSS_SHAPES.has(c.shape)) return setGot(null);
    setGot((o) => (o?.id === el.id ? o : null));
    let live = true;
    const { id, frame } = el;
    shapeGeom(c.shape, c.adjust ?? [], !!c.flipH, !!c.flipV, frame.w, frame.h)
      .then((g) => live && setGot({ id, w: frame.w, h: frame.h, g }))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const geom = got?.id === el?.id ? got?.g : undefined;
  if (!el || !c || !got || !geom || !geom.h.length || tool !== "select" || el.locked) return null;
  // 기하는 받은 크기 기준, 화면은 지금 frame (이동·크기·회전 미리보기, 중단점 재정의)
  const base = el.frame;
  const f = frames[el.id] ?? base;
  const sx = got.w ? f.w / got.w : 1;
  const sy = got.h ? f.h / got.h : 1;

  /** 렌더된 이 도형의 SVG */
  const shapeHost = () => renderRoot()?.querySelector(`[data-el-id="${CSS.escape(el.id)}"] .sf-shape-svg`) ?? null;

  /** 끄는 동안 미리보기: 응답을 기다리는 중이면 마지막 값만 다시 묻는다 */
  const requestPreview = (v: number[]) => {
    const st = pending.current;
    if (st.busy) {
      st.next = v;
      return;
    }
    st.busy = true;
    Promise.all([shapeGeom(c.shape, v, !!c.flipH, !!c.flipV, got.w, got.h), shapePreviewSvg(el.id, v)])
      .then(([g, svg]) => {
        if (!active.current) return;
        const host = shapeHost();
        if (host) patchShapeSvg(host, svg);
        setDrag((d) => (d ? { ...d, preview: g } : d));
      })
      .catch(() => {})
      .finally(() => {
        st.busy = false;
        if (st.next) {
          const n = st.next;
          st.next = null;
          if (active.current) requestPreview(n);
        }
      });
  };

  /** 끌기 전 경로로 되돌린다 (값이 안 바뀌었거나 커밋 실패) */
  const restore = (saved: string | null) => {
    const g = shapeHost()?.querySelector(":scope > g");
    if (g && saved !== null) g.innerHTML = saved;
  };

  /** 화면 좌표 → 기하 좌표 (회전 되돌리고, 늘어난 비율 되돌림) */
  const toLocal = (clientX: number, clientY: number): [number, number] => {
    const p = toStage(clientX, clientY);
    const r = rotate(p.x - (f.x + f.w / 2), p.y - (f.y + f.h / 2), -f.rotation);
    return [(r.x + f.w / 2) / sx, (r.y + f.h / 2) / sy];
  };

  const end = async (e: React.PointerEvent, i: number, cancel: boolean) => {
    if (!drag || drag.hi !== i) return;
    (e.target as Element).releasePointerCapture(e.pointerId);
    active.current = false;
    pending.current.next = null;
    const { v, saved } = drag;
    const same = v.length === geom.v.length && v.every((x, j) => Math.abs(x - geom.v[j]) < 1e-6);
    if (cancel || same) {
      setDrag(null);
      return restore(saved);
    }
    // 커밋한 값으로 다시 그려질 때까지 핸들은 놓은 자리에 둔다 (key 가 바뀌면 지워진다)
    setDrag({ ...drag, hi: -1 });
    const ok = await editor().apply({ type: "setContent", elementId: el.id, content: { ...c, adjust: v } });
    if (!ok) {
      setDrag(null);
      restore(saved);
    }
  };

  const values = drag?.v ?? geom.v;
  const shown = drag?.preview ?? null;
  const r = 6 / scale;

  return (
    <div className="sa-layer">
      <svg className="sa-svg" viewBox={`0 0 ${stage.w} ${stage.h}`}>
        <g transform={`translate(${f.x} ${f.y}) rotate(${f.rotation} ${f.w / 2} ${f.h / 2})`}>
          {geom.h.map((h, i) => {
            const [x, y] = handlePos((shown ?? geom).h[i] ?? h, values);
            return (
              <circle
                key={i}
                className={`sa-handle${drag?.hi === i ? " is-active" : ""}`}
                cx={x * sx}
                cy={y * sy}
                r={r}
                strokeWidth={1.5 / scale}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  e.preventDefault();
                  (e.target as Element).setPointerCapture(e.pointerId);
                  active.current = true;
                  const saved = shapeHost()?.querySelector(":scope > g")?.innerHTML ?? null;
                  setDrag({ hi: i, v: geom.v, preview: null, saved });
                }}
                onPointerMove={(e) => {
                  if (!drag || drag.hi !== i) return;
                  let v = dragValues(h, drag.v, toLocal(e.clientX, e.clientY));
                  if (e.shiftKey && h.t === "A") v = v.map((x, j) => (j === h.i ? Math.round(x / 15) * 15 : x));
                  setDrag({ ...drag, v });
                  requestPreview(v);
                }}
                onPointerUp={(e) => void end(e, i, false)}
                onPointerCancel={(e) => void end(e, i, true)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  // 이 핸들이 움직이는 값만 기본값으로
                  const idx = h.t === "Xy" ? [h.ix, h.iy] : [h.i];
                  const adj = [...geom.v];
                  void shapeGeom(c.shape, [], false, false, base.w, base.h).then((d) => {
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
