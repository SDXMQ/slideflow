import { useEffect, useState } from "react";
import { slideSequence, targetAnim, updateAnim, useAnimSel, type AnimRef } from "../../animation/sequence.ts";
import { useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";
import "./pathEdit.css";

type P = [number, number];

/** 점이 이보다 많으면 (손그림) 점 핸들을 그리지 않는다 */
const MAX_HANDLES = 120;

/** 꺾은선에서 p 에 가장 가까운 구간 번호와 거리 */
function nearestSegment(pts: P[], p: P): { i: number; d: number } {
  let best = { i: 0, d: Infinity };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / l2));
    const d = Math.hypot(p[0] - (ax + t * (bx - ax)), p[1] - (ay + t * (by - ay)));
    if (d < best.d) best = { i, d };
  }
  return best;
}

/**
 * 이동 경로 보기·편집: 애니메이션 탭·창을 열면 선택 요소의 이동 경로를 점선으로 보인다
 * (초록 = 시작, 빨강 = 끝, 끝 자리에 요소 윤곽). 고른 효과의 경로는 점을 끌어 고친다.
 * 선을 더블클릭하면 점 추가, 점을 고르고 Delete 면 점 삭제. 고칠 때마다 Undo 1단계.
 * 경로는 요소 가운데에서 시작한다 (첫 점은 움직이지 않는다).
 */
function AnimPathLayer({ scale, toStage }: CanvasLayerProps) {
  const slide = useCurrentSlide();
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const show = useEditor((s) => s.activeTab === "animations" || s.rightPane === "animation");
  const sel = useAnimSel((s) => s.sel);
  const [drag, setDrag] = useState<{ ref: AnimRef; pts: P[] } | null>(null);
  const [picked, setPicked] = useState<{ ref: AnimRef; i: number } | null>(null);

  const target = show ? targetAnim(slide, selection, sel) : null;
  const tRef = target && target.anim.preset === "motion-path" ? { elementId: target.elementId, index: target.index } : null;

  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable]")) return;
      const el = slide?.elements.find((x) => x.id === picked.ref.elementId);
      const path = el?.animations[picked.ref.index]?.path;
      if (!path || path.length <= 2 || picked.i === 0) return;
      e.preventDefault();
      e.stopPropagation();
      setPicked(null);
      void updateAnim({ path: path.filter((_, j) => j !== picked.i) }, picked.ref);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [picked, slide]);

  if (!slide || !show || tool !== "select") return null;
  const items = slideSequence(slide).filter((it) => selection.includes(it.elementId) && it.anim.preset === "motion-path" && (it.anim.path?.length ?? 0) >= 2);
  if (!items.length) return null;

  const k = 1 / scale;
  const same = (a: AnimRef | null, b: AnimRef) => !!a && a.elementId === b.elementId && a.index === b.index;

  return (
    <div className="pe-layer">
      <svg className="pe-svg" style={{ width: "100%", height: "100%" }}>
        {items.map((it) => {
          const ref = { elementId: it.elementId, index: it.index };
          const f = it.element.frame;
          const cx = f.x + f.w / 2;
          const cy = f.y + f.h / 2;
          const raw = (drag && same(drag.ref, ref) ? drag.pts : it.anim.path!) as P[];
          const [x0, y0] = raw[0];
          const pts = raw.map(([x, y]) => [cx + x - x0, cy + y - y0] as P);
          const editable = same(tRef, ref);
          const end = pts[pts.length - 1];
          const line = pts.map((p) => p.join(",")).join(" ");

          const toPath = (e: { clientX: number; clientY: number }): P => {
            const p = toStage(e.clientX, e.clientY);
            return [Math.round(p.x - cx + x0), Math.round(p.y - cy + y0)];
          };
          const grab = (e: React.PointerEvent, i: number) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            setPicked({ ref, i });
            if (i === 0) return;
            const target = e.currentTarget as Element;
            target.setPointerCapture(e.pointerId);
            let latest: P[] | null = null;
            const move = (ev: PointerEvent) => {
              latest = raw.map((p, j) => (j === i ? toPath(ev) : p));
              setDrag({ ref, pts: latest });
            };
            const up = () => {
              target.removeEventListener("pointermove", move as EventListener);
              target.removeEventListener("pointerup", up);
              target.removeEventListener("pointercancel", up);
              if (!latest) return setDrag(null);
              void updateAnim({ path: latest }, ref).finally(() => setDrag(null));
            };
            target.addEventListener("pointermove", move as EventListener);
            target.addEventListener("pointerup", up);
            target.addEventListener("pointercancel", up);
          };

          return (
            <g key={`${it.elementId}-${it.index}`} className={`ap-path${editable ? " is-target" : ""}`}>
              {editable && (
                <polyline
                  points={line}
                  className="pe-hit"
                  strokeWidth={12 * k}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    const p = toPath(e);
                    const { i } = nearestSegment(raw, p);
                    void updateAnim({ path: [...raw.slice(0, i + 1), p, ...raw.slice(i + 1)] }, ref);
                  }}
                />
              )}
              <polyline points={line} className="ap-line" strokeWidth={(editable ? 2 : 1.25) * k} strokeDasharray={`${6 * k} ${4 * k}`} />
              <rect className="ap-ghost" x={end[0] - f.w / 2} y={end[1] - f.h / 2} width={f.w} height={f.h} strokeWidth={k} strokeDasharray={`${4 * k} ${4 * k}`} />
              <polygon className="ap-start" points={`${pts[0][0] - 6 * k},${pts[0][1] - 7 * k} ${pts[0][0] + 8 * k},${pts[0][1]} ${pts[0][0] - 6 * k},${pts[0][1] + 7 * k}`} />
              <rect className="ap-end" x={end[0] - 5 * k} y={end[1] - 5 * k} width={10 * k} height={10 * k} />
              {editable &&
                pts.length <= MAX_HANDLES &&
                pts.map((p, i) =>
                  i === 0 ? null : (
                    <rect
                      key={i}
                      className={`pe-node${picked && same(picked.ref, ref) && picked.i === i ? " is-on" : ""}`}
                      x={p[0] - 4.5 * k}
                      y={p[1] - 4.5 * k}
                      width={9 * k}
                      height={9 * k}
                      strokeWidth={1.5 * k}
                      onPointerDown={(e) => grab(e, i)}
                    />
                  ),
                )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** 선택 요소 기준 레이어라 선택 상자(100)보다 위, 그리기 도구보다 아래 */
const layer: CanvasLayerDef = { id: "anim-path", order: 130, Component: AnimPathLayer };
export default layer;
