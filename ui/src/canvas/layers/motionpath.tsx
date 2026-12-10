import { useEffect, useRef, useState } from "react";
import { editor, useEditor, useSelectedElements } from "../../editor/store.ts";
import { findFx, setSelectionFx } from "../../effects/actions.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

/** 문서가 없을 때 쓰는 고정 크기 (셀렉터가 매번 새 객체를 돌려주지 않게) */
const DEFAULT_SIZE = { width: 1920, height: 1080 };

/**
 * 이동 경로 레이어.
 * - tool === "motion-path": 선택 요소 중심에서 시작하는 꺾은선을 클릭으로 그린다.
 *   더블클릭·Enter 로 끝내면 motionPath 효과 1회 커밋, Esc 취소 (DESIGN §3: 그리는 동안은 UI 상태만).
 * - 그 밖에는 선택 요소의 경로를 점선으로 보여 준다 (포인터 받지 않음).
 * 점은 요소 원래 위치(중심) 기준 이동량으로 저장한다.
 */
function MotionPathLayer({ scale, toStage }: CanvasLayerProps) {
  const tool = useEditor((s) => s.tool);
  const size = useEditor((s) => s.doc?.meta.size ?? DEFAULT_SIZE);
  const sel = useSelectedElements();
  const el = sel.length === 1 ? sel[0] : undefined;
  const [pts, setPts] = useState<[number, number][]>([]);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const ptsRef = useRef(pts);
  ptsRef.current = pts;
  const drawing = tool === "motion-path" && !!el;

  const center: [number, number] | null = el ? [el.frame.x + el.frame.w / 2, el.frame.y + el.frame.h / 2] : null;

  const finish = async () => {
    const p = ptsRef.current;
    setPts([]);
    setHover(null);
    editor().setTool("select");
    if (!center || p.length < 1) return;
    const points: [number, number][] = [[0, 0], ...p.map(([x, y]) => [Math.round(x - center[0]), Math.round(y - center[1])] as [number, number])];
    const prev = findFx(el, "motionPath");
    await setSelectionFx("motionPath", () => ({
      type: "motionPath",
      points,
      durationMs: prev?.durationMs ?? Math.min(6000, Math.max(1200, points.length * 700)),
      repeat: prev?.repeat ?? false,
      autoRotate: prev?.autoRotate ?? false,
      easing: prev?.easing ?? "ease-in-out",
    }));
  };

  useEffect(() => {
    if (!drawing) {
      setPts([]);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPts([]);
        editor().setTool("select");
      } else if (e.key === "Enter") {
        e.preventDefault();
        void finish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing]);

  if (!el || !center) return null;
  const saved = findFx(el, "motionPath");
  if (!drawing && !saved) return null;

  const line = drawing ? [center, ...pts, ...(hover ? [hover] : [])] : saved!.points.map(([x, y]) => [center[0] + x, center[1] + y] as [number, number]);
  const end = line[line.length - 1];
  const sw = 2 / scale;

  return (
    <div
      className={`fx-path-layer${drawing ? " is-drawing" : ""}`}
      onPointerDown={(e) => {
        if (!drawing || e.button !== 0) return;
        e.stopPropagation();
        const p = toStage(e.clientX, e.clientY);
        setPts((s) => [...s, [p.x, p.y]]);
      }}
      onPointerMove={(e) => {
        if (!drawing) return;
        const p = toStage(e.clientX, e.clientY);
        setHover([p.x, p.y]);
      }}
      onDoubleClick={(e) => {
        if (!drawing) return;
        e.stopPropagation();
        // 더블클릭의 두 번째 클릭이 같은 점을 한 번 더 넣으므로 뺀다
        setPts((s) => s.slice(0, -1));
        ptsRef.current = ptsRef.current.slice(0, -1);
        void finish();
      }}
    >
      <svg className="fx-path-svg" viewBox={`0 0 ${size.width} ${size.height}`}>
        <polyline points={line.map((p) => p.join(",")).join(" ")} fill="none" strokeWidth={sw} strokeDasharray={`${8 / scale} ${6 / scale}`} />
        {line.map((p, i) => (
          <circle key={i} cx={p[0]} cy={p[1]} r={(i === 0 ? 6 : 4) / scale} strokeWidth={sw / 2} />
        ))}
        {end && line.length > 1 && (
          <rect
            className="fx-path-ghost"
            x={end[0] - el.frame.w / 2}
            y={end[1] - el.frame.h / 2}
            width={el.frame.w}
            height={el.frame.h}
            strokeWidth={sw / 2}
            strokeDasharray={`${4 / scale} ${4 / scale}`}
          />
        )}
      </svg>
      {drawing && <div className="fx-path-hint" style={{ fontSize: 12 / scale, padding: `${4 / scale}px ${8 / scale}px`, top: 8 / scale, left: 8 / scale }}>클릭: 점 추가 · 더블클릭/Enter: 끝내기 · Esc: 취소</div>}
    </div>
  );
}

const layer: CanvasLayerDef = { id: "motion-path", order: 150, Component: MotionPathLayer };
export default layer;
