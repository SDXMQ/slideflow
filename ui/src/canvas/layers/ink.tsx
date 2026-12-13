import { useEffect, useRef, useState } from "react";
import { currentSlide, editor, useEditor } from "../../editor/store.ts";
import { defaultStyle, type Command, type Element, type Id } from "../../model.ts";
import { hitsStroke, inkPath, inkStageStrokes, pointInPolygon, strokeElement, type Pt, type StrokeStyle } from "../../ink/geometry.ts";
import { recognizeInkShape } from "../../ink/recognize.ts";
import { projectOntoRulerEdge, rulerEdgeSnap } from "../../ink/ruler.ts";
import { currentStrokeStyle, isInkTool, useInk } from "../../ink/state.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

/**
 * 그리기 탭의 캔버스 레이어 (펜·형광펜·지우개·올가미).
 * editor.tool 이 그리기 도구일 때만 포인터를 받는다.
 *
 * DESIGN §3: 그리는 동안은 이 레이어의 SVG 만 갱신하고(IPC 없음), 손을 떼면 커맨드 1회.
 * - 펜/형광펜: 획 하나 = 잉크 요소 하나 (insertElement). 선택·이동·리사이즈·지우기·Undo 가
 *   기존 요소 동작을 그대로 쓰므로 가장 단순하고 견고하다.
 * - 지우개: 지나간 잉크 요소를 즉시 숨기고, 떼면 deleteElement 묶음 1회.
 * - 올가미: 획 점이 모두 올가미 안에 있는 잉크 요소를 선택하고 선택 도구로 돌아간다.
 */

const ERASER_PX = 8; // 화면 px
const MIN_STEP_PX = 1.5; // 이보다 가까운 점은 버린다 (화면 px)

type Gesture =
  | { kind: "draw"; slideId: Id; pts: Pt[]; style: StrokeStyle; rulerEdge?: -1 | 1 }
  | { kind: "erase"; last: Pt; hit: Set<Id>; strokes: { id: Id; s: { pts: Pt[]; width: number }[] }[] }
  | { kind: "lasso"; pts: Pt[] };

interface Pending {
  key: number;
  d: string;
  style: StrokeStyle;
}

function InkLayer({ scale, toStage }: CanvasLayerProps) {
  const tool = useEditor((s) => s.tool);
  const active = isInkTool(tool);
  const rootRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<SVGPathElement>(null);
  const cursorRef = useRef<SVGCircleElement>(null);
  const gRef = useRef<Gesture | null>(null);
  const rafRef = useRef(0);
  const keyRef = useRef(0);
  const [pending, setPending] = useState<Pending[]>([]);
  const [live, setLive] = useState<{ kind: Gesture["kind"]; style?: StrokeStyle } | null>(null);

  const renderedEl = (id: Id) =>
    rootRef.current?.parentElement?.querySelector<HTMLElement>(`.slide-render [data-el-id="${CSS.escape(id)}"]`) ?? null;

  const cancel = () => {
    const g = gRef.current;
    gRef.current = null;
    cancelAnimationFrame(rafRef.current);
    if (g?.kind === "erase") g.hit.forEach((id) => renderedEl(id)?.style.removeProperty("visibility"));
    setLive(null);
  };

  // Esc: 진행 중인 동작 취소 후 선택 도구로
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      cancel();
      editor().setTool("select");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // 도구가 바뀌면 진행 중 동작 정리
  useEffect(() => cancel, [tool]); // eslint-disable-line react-hooks/exhaustive-deps

  const stagePt = (e: { clientX: number; clientY: number }): Pt => {
    const p = toStage(e.clientX, e.clientY);
    return [p.x, p.y];
  };

  const redrawLive = () => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const g = gRef.current;
      if (!g || !liveRef.current) return;
      if (g.kind === "draw") liveRef.current.setAttribute("d", inkPath(g.pts));
      else if (g.kind === "lasso") liveRef.current.setAttribute("d", g.pts.length > 1 ? inkPath(g.pts) + "Z" : "");
    });
  };

  const eraseAt = (g: Extract<Gesture, { kind: "erase" }>, p: Pt) => {
    const r = ERASER_PX / scale;
    // 빠르게 움직여도 건너뛰지 않게 이전 위치와의 사이를 r 간격으로 샘플링
    const n = Math.max(1, Math.ceil(Math.hypot(p[0] - g.last[0], p[1] - g.last[1]) / r));
    for (let i = 1; i <= n; i++) {
      const q: Pt = [g.last[0] + ((p[0] - g.last[0]) * i) / n, g.last[1] + ((p[1] - g.last[1]) * i) / n];
      for (const el of g.strokes) {
        if (g.hit.has(el.id)) continue;
        if (el.s.some((s) => hitsStroke(q, s, r))) {
          g.hit.add(el.id);
          const dom = renderedEl(el.id);
          if (dom) dom.style.visibility = "hidden";
        }
      }
    }
    g.last = p;
  };

  const moveCursor = (p: Pt) => {
    const c = cursorRef.current;
    if (!c) return;
    c.setAttribute("cx", String(p[0]));
    c.setAttribute("cy", String(p[1]));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!active || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const slide = currentSlide();
    if (!slide) return;
    const p = stagePt(e);
    rootRef.current?.setPointerCapture(e.pointerId);
    const style = currentStrokeStyle(tool);
    if (style) {
      const ruler = useInk.getState().ruler;
      const snap = ruler.visible ? rulerEdgeSnap(p, ruler, 24 / scale) : null;
      gRef.current = {
        kind: "draw",
        slideId: slide.id,
        pts: [snap ? snap.snapped : p],
        style,
        rulerEdge: snap?.edge,
      };
      setLive({ kind: "draw", style });
    } else if (tool === "eraser") {
      const strokes = slide.elements.filter((el) => el.content.type === "ink").map((el) => ({ id: el.id, s: inkStageStrokes(el) }));
      const g: Gesture = { kind: "erase", last: p, hit: new Set(), strokes };
      gRef.current = g;
      eraseAt(g, p);
    } else if (tool === "lasso") {
      gRef.current = { kind: "lasso", pts: [p] };
      setLive({ kind: "lasso" });
    }
    redrawLive();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!active) return;
    e.stopPropagation();
    const g = gRef.current;
    const last = stagePt(e);
    if (tool === "eraser") moveCursor(last);
    if (!g) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const pts = events.length ? events.map(stagePt) : [last];
    if (g.kind === "erase") {
      pts.forEach((p) => eraseAt(g, p));
      return;
    }
    const minStep = MIN_STEP_PX / scale;
    const ruler = useInk.getState().ruler;
    for (const raw of pts) {
      const p = g.kind === "draw" && g.rulerEdge ? projectOntoRulerEdge(raw, ruler, g.rulerEdge) : raw;
      const prev = g.pts[g.pts.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= minStep) g.pts.push(p);
    }
    redrawLive();
  };

  const onPointerUp = async (e: React.PointerEvent) => {
    if (!active) return;
    e.stopPropagation();
    const g = gRef.current;
    gRef.current = null;
    cancelAnimationFrame(rafRef.current);
    liveRef.current?.setAttribute("d", "");
    setLive(null);
    if (!g) return;
    const s = editor();

    if (g.kind === "draw") {
      const rec = tool === "pen" && useInk.getState().inkToShape ? recognizeInkShape(g.pts) : null;
      const el: Omit<Element, "id"> = rec
        ? (() => {
            const st = defaultStyle();
            st.border = { width: Math.max(2, Math.round(g.style.width)), color: g.style.color, style: "solid" };
            return { frame: rec.frame, style: st, effects: [], animations: [], content: { type: "shape", shape: rec.kind } };
          })()
        : strokeElement(g.rulerEdge && g.pts.length >= 2 ? [g.pts[0], g.pts[g.pts.length - 1]] : g.pts, g.style);
      const key = ++keyRef.current;
      // 커밋이 끝나 코어 렌더가 올 때까지 획을 그대로 보여 준다 (깜빡임 방지)
      setPending((ps) => [...ps, { key, d: inkPath(g.pts), style: g.style }]);
      await s.apply({ type: "insertElement", slideId: g.slideId, element: { ...el, id: "" } } as Command);
      setPending((ps) => ps.filter((x) => x.key !== key));
    } else if (g.kind === "erase") {
      if (g.hit.size === 0) return;
      const ids = [...g.hit];
      const cmds: Command[] = ids.map((elementId) => ({ type: "deleteElement", elementId }));
      const ok = await s.apply(cmds.length === 1 ? cmds[0] : { type: "batch", commands: cmds });
      if (!ok) ids.forEach((id) => renderedEl(id)?.style.removeProperty("visibility"));
    } else if (g.kind === "lasso") {
      if (g.pts.length < 3) return;
      const slide = currentSlide();
      const ids =
        slide?.elements
          .filter((el) => {
            const strokes = inkStageStrokes(el);
            return strokes.length > 0 && strokes.every((st) => st.pts.every((p) => pointInPolygon(p, g.pts)));
          })
          .map((el) => el.id) ?? [];
      s.setSelection(ids);
      // 고른 획을 바로 옮기거나 지울 수 있게 선택 도구로
      if (ids.length) s.setTool("select");
    }
  };

  if (!active && pending.length === 0) return null;

  return (
    <div
      ref={rootRef}
      className={`ink-layer ink-tool-${tool}`}
      style={{ pointerEvents: active ? "auto" : "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => cancel()}
      onPointerLeave={() => tool === "eraser" && moveCursor([-1000, -1000])}
    >
      <svg className="ink-svg">
        {pending.map((p) => (
          <path key={p.key} d={p.d} {...strokeAttrs(p.style)} />
        ))}
        {live?.kind === "draw" && live.style && <path ref={liveRef} {...strokeAttrs(live.style)} />}
        {live?.kind === "lasso" && (
          <path ref={liveRef} className="ink-lasso" fill="none" strokeWidth={1.5 / scale} strokeDasharray={`${6 / scale} ${4 / scale}`} />
        )}
        {tool === "eraser" && <circle ref={cursorRef} className="ink-eraser-cursor" cx={-1000} cy={-1000} r={ERASER_PX / scale} strokeWidth={1 / scale} />}
      </svg>
    </div>
  );
}

function strokeAttrs(s: StrokeStyle) {
  return {
    fill: "none",
    stroke: s.color,
    strokeWidth: s.width,
    strokeOpacity: s.opacity < 1 ? s.opacity : undefined,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
}

const layer: CanvasLayerDef = { id: "ink", order: 200, Component: InkLayer };
export default layer;
