import { useEffect, useRef } from "react";
import { RotateCw, X } from "lucide-react";
import { normalizeAngleDeg } from "../../ink/ruler.ts";
import { useInk } from "../../ink/state.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

/**
 * 그리기 눈금자 스텐실 레이어 (order: 210).
 * 바깥 래퍼는 pointer-events: none 으로 두어 눈금자 가장자리 바깥을 그릴 때 아래 InkLayer 로 전달되게 한다.
 */
function RulerLayer({ scale, toStage }: CanvasLayerProps) {
  const ruler = useInk((s) => s.ruler);
  const setRuler = useInk((s) => s.setRuler);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !ruler.visible) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 15 : 1;
      const delta = e.deltaY > 0 ? step : -step;
      const cur = useInk.getState().ruler.angleDeg;
      setRuler({ angleDeg: normalizeAngleDeg(cur + delta) });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ruler.visible, setRuler]);

  if (!ruler.visible) return null;

  const startMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.stopPropagation();
    e.preventDefault();
    const host = e.currentTarget;
    host.setPointerCapture(e.pointerId);
    const startPt = toStage(e.clientX, e.clientY);
    const initX = useInk.getState().ruler.x;
    const initY = useInk.getState().ruler.y;

    const onMove = (ev: PointerEvent) => {
      const p = toStage(ev.clientX, ev.clientY);
      setRuler({ x: Math.round(initX + (p.x - startPt.x)), y: Math.round(initY + (p.y - startPt.y)) });
    };
    const onUp = () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", onUp);
    };
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerup", onUp);
    host.addEventListener("pointercancel", onUp);
  };

  const startRotate = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const btn = e.currentTarget;
    btn.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      const st = useInk.getState().ruler;
      const p = toStage(ev.clientX, ev.clientY);
      const deg = (Math.atan2(p.y - st.y, p.x - st.x) * 180) / Math.PI;
      setRuler({ angleDeg: normalizeAngleDeg(ev.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg)) });
    };
    const onUp = () => {
      btn.removeEventListener("pointermove", onMove);
      btn.removeEventListener("pointerup", onUp);
      btn.removeEventListener("pointercancel", onUp);
    };
    btn.addEventListener("pointermove", onMove);
    btn.addEventListener("pointerup", onUp);
    btn.addEventListener("pointercancel", onUp);
  };

  const tickCount = Math.floor(ruler.length / 20);
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i * 20);
  const uiScale = 1 / Math.max(0.25, scale);

  return (
    <div className="ink-ruler-layer">
      <div
        ref={bodyRef}
        className="ink-ruler-body"
        style={{
          width: ruler.length,
          height: ruler.width,
          left: ruler.x,
          top: ruler.y,
          transform: `translate(-50%, -50%) rotate(${ruler.angleDeg}deg)`,
        }}
        onPointerDown={startMove}
      >
        <svg className="ink-ruler-ticks" viewBox={`0 0 ${ruler.length} ${ruler.width}`} preserveAspectRatio="none">
          {ticks.map((x) => {
            const major = x % 100 === 0;
            const len = major ? 16 : 8;
            return (
              <g key={x}>
                <line x1={x} y1={0} x2={x} y2={len} stroke="currentColor" strokeWidth={major ? 1.5 : 1} />
                <line x1={x} y1={ruler.width - len} x2={x} y2={ruler.width} stroke="currentColor" strokeWidth={major ? 1.5 : 1} />
              </g>
            );
          })}
        </svg>

        <button
          type="button"
          className="ink-ruler-rot is-left"
          title="끌어서 눈금자 회전 (Shift: 15° 단위)"
          style={{ transform: `scale(${uiScale})` }}
          onPointerDown={startRotate}
        >
          <RotateCw size={13} />
        </button>

        <span className="ink-ruler-angle" style={{ transform: `scale(${uiScale})` }}>
          {Math.round(ruler.angleDeg)}°
        </span>

        <button
          type="button"
          className="ink-ruler-close"
          title="눈금자 닫기"
          style={{ transform: `scale(${uiScale})` }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setRuler({ visible: false })}
        >
          <X size={13} />
        </button>

        <button
          type="button"
          className="ink-ruler-rot is-right"
          title="끌어서 눈금자 회전 (Shift: 15° 단위)"
          style={{ transform: `scale(${uiScale})` }}
          onPointerDown={startRotate}
        >
          <RotateCw size={13} />
        </button>
      </div>
    </div>
  );
}

const layer: CanvasLayerDef = { id: "ruler", order: 210, Component: RulerLayer };
export default layer;
