import { useEffect, useRef, useState } from "react";
import { animPathOfTool, finishPathDraw } from "../../animation/sequence.ts";
import { insertPathAt, pathOfTool } from "../../editor/insert.ts";
import { editor, useEditor } from "../../editor/store.ts";
import { draftToSubpath, flattenSubpath, svgD, type Pt } from "../../shapes/pathGeom.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

/** 그리는 중인 경로: 확정된 꼭짓점 목록 (각 꼭짓점은 클릭 점 하나 또는 끈 선 한 줄기) */
interface Draft {
  /** 클릭한 점 또는 손으로 그린 점들. 손그림 줄기는 여러 점 */
  runs: Pt[][];
}

/** 첫 점 근처를 누르면 닫는다 (화면 px) */
const CLOSE_PX = 10;
/** 이만큼 끌면 손그림 (화면 px) */
const DRAG_PX = 4;

/**
 * 자유형·곡선·낙서 그리기 (tool === "path:freeform" | "path:curve" | "path:scribble").
 * - 자유형: 클릭하면 꺾은 점, 누른 채 끌면 손그림. 더블클릭·Enter 로 끝내고 첫 점을 누르면 닫는다.
 * - 곡선: 클릭한 점을 지나는 부드러운 곡선. 끝내기·닫기는 같다.
 * - 낙서: 누른 채 그리고 떼면 끝 (시작점 근처에서 떼면 닫힌 도형).
 * Esc 취소, Backspace 마지막 점 지우기. 끝나면 경로 도형 1개 삽입 = Undo 1단계.
 *
 * 사용자 지정 이동 경로(tool === "anim-path:line|curve|freeform|scribble")도 같은 방법으로 그리고,
 * 끝나면 선택 요소의 이동 경로 효과가 된다 (선: 누른 곳에서 뗀 곳까지 직선).
 */
function PathDrawLayer({ scale, toStage }: CanvasLayerProps) {
  const tool = useEditor((s) => s.tool);
  const size = useEditor((s) => s.doc?.meta.size);
  const animKind = animPathOfTool(tool);
  const isLine = animKind === "line";
  const kind = pathOfTool(tool) ?? (isLine ? "scribble" : animKind);
  const [draft, setDraft] = useState<Draft>({ runs: [] });
  const [hover, setHover] = useState<Pt | null>(null);
  const ref = useRef(draft);
  ref.current = draft;
  /** 누르고 있는 동안: 시작점과 끌기 중인 점들 */
  const press = useRef<{ start: Pt; pts: Pt[]; dragging: boolean; sx: number; sy: number } | null>(null);

  const reset = () => {
    press.current = null;
    setDraft({ runs: [] });
    setHover(null);
  };

  const finish = async (runs: Pt[][], closed: boolean) => {
    reset();
    if (!kind) return;
    const sp = draftToSubpath(kind, runs, closed, 2.5 / Math.max(scale, 0.05) / 2);
    editor().setTool("select");
    if (!sp) return;
    if (animKind) await finishPathDraw(flattenSubpath(sp));
    else await insertPathAt([sp]);
  };

  useEffect(() => {
    if (!kind) return reset();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        reset();
        editor().setTool("select");
      } else if (e.key === "Enter") {
        e.preventDefault();
        void finish(ref.current.runs, false);
      } else if (e.key === "Backspace" && ref.current.runs.length) {
        e.preventDefault();
        setDraft((d) => ({ runs: d.runs.slice(0, -1) }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  if (!kind) return null;
  const W = size?.width ?? 1920;
  const H = size?.height ?? 1080;
  const runs = draft.runs;
  const first = runs[0]?.[0];
  const nearFirst = (p: Pt) => !!first && runs.length > 1 && Math.hypot(p[0] - first[0], p[1] - first[1]) * scale < CLOSE_PX;

  // 미리보기: 확정된 점 + 끌고 있는 줄기 + 마우스 위치까지
  const live: Pt[][] = [...runs];
  if (isLine && press.current) live.push([press.current.start], [hover ?? press.current.start]);
  else if (press.current?.dragging) live.push(press.current.pts);
  else if (hover && kind !== "scribble" && runs.length) live.push([hover]);
  const preview = live.length ? draftToSubpath(kind, live, false, 1) : null;
  const sw = 2 / scale;

  return (
    <div
      className="ins-draw-layer"
      title={
        isLine
          ? "누른 곳에서 뗀 곳까지 직선 경로 · Esc 취소"
          : kind === "scribble"
          ? "누른 채 그리기 · 시작점에서 떼면 닫힌 도형 · Esc 취소"
          : "클릭: 점 추가 · 끌기: 손그림 · 첫 점 클릭: 닫기 · 더블클릭/Enter: 끝내기 · Backspace: 점 지우기 · Esc: 취소"
      }
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const p = toStage(e.clientX, e.clientY);
        const pt: Pt = [p.x, p.y];
        if (kind !== "scribble" && nearFirst(pt)) {
          void finish(ref.current.runs, true);
          return;
        }
        press.current = { start: pt, pts: [pt], dragging: kind === "scribble", sx: e.clientX, sy: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        if (kind === "scribble") setDraft({ runs: [] });
      }}
      onPointerMove={(e) => {
        const p = toStage(e.clientX, e.clientY);
        const pt: Pt = [p.x, p.y];
        const pr = press.current;
        if (pr) {
          // 곡선 도구는 끌어도 점 하나로 (위치만 따라간다)
          if (!pr.dragging && kind === "freeform" && Math.hypot(e.clientX - pr.sx, e.clientY - pr.sy) >= DRAG_PX) pr.dragging = true;
          if (pr.dragging) pr.pts.push(pt);
          else pr.pts = [pt];
        }
        setHover(pt);
      }}
      onPointerUp={(e) => {
        const pr = press.current;
        press.current = null;
        if (!pr) return;
        e.stopPropagation();
        if (isLine) {
          void finish([[pr.start], [pr.pts[pr.pts.length - 1]]], false);
          return;
        }
        if (kind === "scribble") {
          const end = pr.pts[pr.pts.length - 1];
          const closed = pr.pts.length > 8 && Math.hypot(end[0] - pr.start[0], end[1] - pr.start[1]) * scale < CLOSE_PX * 2;
          void finish([pr.pts], closed);
          return;
        }
        const run = pr.dragging ? pr.pts : [pr.pts[pr.pts.length - 1]];
        // 손그림 줄기는 누른 점(앞 꼭짓점)에서 시작하므로, 처음이면 그 점도 꼭짓점으로
        setDraft((d) => ({ runs: pr.dragging && d.runs.length === 0 ? [[pr.start], run] : [...d.runs, run] }));
      }}
      onPointerCancel={() => reset()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        // 더블클릭의 두 번째 클릭이 같은 점을 한 번 더 넣으므로 뺀다
        void finish(ref.current.runs.slice(0, -1), false);
      }}
    >
      <svg className="fx-path-svg" viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible" }}>
        {preview && <path d={svgD([preview])} fill="none" stroke="var(--sel)" strokeWidth={sw} />}
        {kind !== "scribble" &&
          runs.map((r, i) => {
            const p = r[r.length - 1];
            const closing = i === 0 && hover && nearFirst(hover);
            return <circle key={i} cx={p[0]} cy={p[1]} r={(closing ? 7 : 4) / scale} fill={closing ? "var(--sel)" : "#fff"} stroke="var(--sel)" strokeWidth={sw / 2} />;
          })}
      </svg>
    </div>
  );
}

const layer: CanvasLayerDef = { id: "insert-path", order: 152, Component: PathDrawLayer };
export default layer;
