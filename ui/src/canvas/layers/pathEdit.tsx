import { useEffect, useRef, useState } from "react";
import { findElement } from "../../editor/objects.ts";
import { cloneSubs, commitPoints, editingContent, localSubpaths, stageToLocal, usePointEdit, type NodeRef } from "../../editor/pointEdit.ts";
import { useEditor } from "../../editor/store.ts";
import type { SubPath } from "../../model.ts";
import { nearestOnPath, splitSegment, svgD, type Pt } from "../../shapes/pathGeom.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";
import "./pathEdit.css";

type Kind = "corner" | "smooth" | "straight";

/** 꼭짓점 종류 바꾸기: 꺾은 점(핸들 따로), 부드러운 점(핸들 일직선·같은 길이), 직선 점(핸들 없음) */
export function setNodeKind(subs: SubPath[], r: NodeRef, kind: Kind): SubPath[] {
  const out = cloneSubs(subs);
  const sp = out[r.sub];
  const n = sp.nodes[r.node];
  const count = sp.nodes.length;
  const prev = sp.closed || r.node > 0 ? sp.nodes[(r.node - 1 + count) % count] : null;
  const next = sp.closed || r.node < count - 1 ? sp.nodes[(r.node + 1) % count] : null;
  if (kind === "straight") {
    delete n.cin;
    delete n.cout;
    n.smooth = false;
  } else if (kind === "corner") {
    n.smooth = false;
  } else {
    // 이웃을 잇는 방향으로 핸들을 편다 (이웃까지 거리의 1/3)
    const a: Pt = prev ? [prev.x, prev.y] : [n.x, n.y];
    const b: Pt = next ? [next.x, next.y] : [n.x, n.y];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const li = prev ? Math.hypot(n.x - prev.x, n.y - prev.y) / 3 : 0;
    const lo = next ? Math.hypot(next.x - n.x, next.y - n.y) / 3 : 0;
    if (prev) n.cin = [n.x - ux * li, n.y - uy * li];
    if (next) n.cout = [n.x + ux * lo, n.y + uy * lo];
    n.smooth = true;
  }
  return out;
}

/** 꼭짓점 지우기 (하위 경로에 점이 둘만 남으면 그 하위 경로를 지운다) */
export function deleteNode(subs: SubPath[], r: NodeRef): SubPath[] {
  const out = cloneSubs(subs);
  const sp = out[r.sub];
  if (sp.nodes.length <= 2) out.splice(r.sub, 1);
  else sp.nodes.splice(r.node, 1);
  return out;
}

/** 경로 열기(선택한 점에서 끊기)·닫기 */
export function toggleClosed(subs: SubPath[], r: NodeRef): SubPath[] {
  const out = cloneSubs(subs);
  const sp = out[r.sub];
  if (!sp.closed) sp.closed = true;
  else {
    // 선택한 점에서 끊는다: 그 점이 처음이자 끝이 되도록 돌린 뒤 같은 점을 끝에 한 번 더
    const rot = [...sp.nodes.slice(r.node), ...sp.nodes.slice(0, r.node)];
    const head = rot[0];
    const end = { ...head, cout: undefined };
    delete end.cout;
    const start = { ...head };
    delete start.cin;
    sp.nodes = [start, ...rot.slice(1), end];
    sp.closed = false;
  }
  return out;
}

/** 끄는 대상 */
type Grab = { r: NodeRef; part: "node" | "cin" | "cout" };

/**
 * 점 편집 레이어. 검은 점 = 꼭짓점, 흰 점 = 곡선 핸들 (고른 점만).
 * - 점·핸들 끌기, 선 위 클릭 = 점 추가, 점 고르고 Delete = 점 삭제, Alt 로 핸들 끌기 = 꺾은 점으로
 * - 떠 있는 도구 모음: 부드러운 점·꺾은 점·직선 점·점 삭제·경로 열기/닫기·완료
 * - Esc·Enter·요소 밖 클릭 = 끝. 고칠 때마다 Undo 1단계
 */
function PathEditLayer({ scale, toStage }: CanvasLayerProps) {
  const elementId = usePointEdit((s) => s.elementId);
  const outline = usePointEdit((s) => s.outline);
  const selected = usePointEdit((s) => s.selected);
  const exists = useEditor((s) => (elementId ? s.selection.length === 1 && s.selection[0] === elementId : false));
  useEditor((s) => s.doc); // 문서가 바뀌면 다시 그린다
  const [draft, setDraft] = useState<SubPath[] | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const el = elementId ? findElement(elementId) : undefined;
  const content = editingContent(el, outline);

  useEffect(() => {
    if (elementId && (!exists || !el || el.locked)) usePointEdit.getState().finish();
  }, [elementId, exists, el]);

  useEffect(() => {
    if (!elementId) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        usePointEdit.getState().finish();
      } else if ((e.key === "Delete" || e.key === "Backspace") && usePointEdit.getState().selected) {
        e.preventDefault();
        e.stopPropagation();
        void apply((s, r) => deleteNode(s, r), true);
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || rootRef.current?.contains(t) || t.closest(".ribbon, .popover, .tabbar, .pe-toolbar, .ctx-menu")) return;
      usePointEdit.getState().finish();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elementId]);

  if (!elementId || !el || !content) return null;
  const f = el.frame;
  const subs = draft ?? localSubpaths(el, content);
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const p = toStage(e.clientX, e.clientY);
    return stageToLocal(f, [p.x, p.y]);
  };

  /** 선택한 점에 바꾸기를 적용하고 커밋 */
  async function apply(fn: (s: SubPath[], r: NodeRef) => SubPath[], clearSel = false) {
    const cur = findElement(elementId!);
    const st = usePointEdit.getState();
    const c = editingContent(cur, st.outline);
    if (!cur || !c || !st.selected) return;
    const next = fn(localSubpaths(cur, c), st.selected);
    if (!next.length) return;
    if (clearSel) st.select(null);
    await commitPoints(cur, next, c.evenodd);
  }

  const startDrag = (e: React.PointerEvent, g: Grab) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    usePointEdit.getState().select(g.r);
    const base = cloneSubs(subs);
    const p0 = local(e);
    const target = e.currentTarget as Element;
    target.setPointerCapture(e.pointerId);
    let moved = false;
    let latest = base;
    const move = (ev: PointerEvent) => {
      const p = local(ev);
      const dx = p[0] - p0[0];
      const dy = p[1] - p0[1];
      if (!moved && Math.hypot(dx, dy) * scale < 2) return;
      moved = true;
      const next = cloneSubs(base);
      const n = next[g.r.sub].nodes[g.r.node];
      const b = base[g.r.sub].nodes[g.r.node];
      if (g.part === "node") {
        n.x = b.x + dx;
        n.y = b.y + dy;
        if (b.cin) n.cin = [b.cin[0] + dx, b.cin[1] + dy];
        if (b.cout) n.cout = [b.cout[0] + dx, b.cout[1] + dy];
      } else {
        const h = b[g.part]!;
        const np: Pt = [h[0] + dx, h[1] + dy];
        n[g.part] = np;
        if (ev.altKey) n.smooth = false;
        const other = g.part === "cin" ? "cout" : "cin";
        const o = b[other];
        if (n.smooth && o) {
          // 부드러운 점: 반대쪽 핸들은 길이를 지키고 방향만 맞춘다
          const vx = n.x - np[0];
          const vy = n.y - np[1];
          const vl = Math.hypot(vx, vy) || 1;
          const ol = Math.hypot(o[0] - b.x, o[1] - b.y);
          n[other] = [n.x + (vx / vl) * ol, n.y + (vy / vl) * ol];
        }
      }
      latest = next;
      setDraft(next);
    };
    const up = () => {
      target.removeEventListener("pointermove", move as EventListener);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      if (!moved) return setDraft(null);
      void commitPoints(el, latest, content.evenodd).finally(() => setDraft(null));
    };
    target.addEventListener("pointermove", move as EventListener);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  /** 선 위를 누르면 그 자리에 점을 넣는다 */
  const addPoint = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const p = local(e);
    const hit = nearestOnPath({ subpaths: subs }, p);
    if (!hit || hit.d * scale > 8) return usePointEdit.getState().select(null);
    const next = cloneSubs(subs);
    const sp = next[hit.sub];
    const i = hit.seg;
    const j = (i + 1) % sp.nodes.length;
    const { a, mid, b } = splitSegment(sp.nodes[i], sp.nodes[j], hit.t);
    sp.nodes[i] = a;
    sp.nodes[j] = b;
    sp.nodes.splice(i + 1, 0, mid);
    usePointEdit.getState().select({ sub: hit.sub, node: i + 1 });
    void commitPoints(el, next, content.evenodd);
  };

  const sel = selected && subs[selected.sub]?.nodes[selected.node] ? selected : null;
  const selNode = sel ? subs[sel.sub].nodes[sel.node] : null;
  const sw = 1.5 / scale;
  const box = 9 / scale;
  const d = svgD(subs);

  return (
    <div ref={rootRef} className="pe-layer">
      <div
        className="pe-frame"
        style={{
          left: f.x,
          top: f.y,
          width: f.w,
          height: f.h,
          transform: f.rotation ? `rotate(${f.rotation}deg)` : undefined,
        }}
      >
        <svg className="pe-svg" width={f.w} height={f.h}>
          {/* 넓은 투명 선: 점 추가 대상 */}
          <path d={d} className="pe-hit" strokeWidth={14 / scale} onPointerDown={addPoint} />
          <path d={d} className="pe-path" strokeWidth={sw} />
          {selNode && (
            <g className="pe-handles">
              {(["cin", "cout"] as const).map((k) => {
                const h = selNode[k];
                if (!h) return null;
                return (
                  <g key={k}>
                    <line x1={selNode.x} y1={selNode.y} x2={h[0]} y2={h[1]} strokeWidth={sw} />
                    <circle cx={h[0]} cy={h[1]} r={box / 2} strokeWidth={sw} onPointerDown={(e) => startDrag(e, { r: sel!, part: k })} />
                  </g>
                );
              })}
            </g>
          )}
          {subs.map((sp, si) =>
            sp.nodes.map((n, ni) => {
              const on = sel?.sub === si && sel.node === ni;
              return (
                <rect
                  key={`${si}-${ni}`}
                  className={`pe-node${on ? " is-on" : ""}`}
                  x={n.x - box / 2}
                  y={n.y - box / 2}
                  width={box}
                  height={box}
                  strokeWidth={sw}
                  onPointerDown={(e) => startDrag(e, { r: { sub: si, node: ni }, part: "node" })}
                />
              );
            }),
          )}
        </svg>
      </div>
      <div
        className="pe-toolbar"
        style={{
          left: f.x,
          top: f.y - 12 / scale,
          transform: `scale(${1 / scale}) translateY(-100%)`,
          transformOrigin: "left top",
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span className="pe-title">점 편집</span>
        <button type="button" disabled={!sel} title="핸들이 일직선인 부드러운 점" onClick={() => void apply((s, r) => setNodeKind(s, r, "smooth"))}>
          부드러운 점
        </button>
        <button
          type="button"
          disabled={!sel}
          title="핸들을 따로 움직이는 꺾은 점 (Alt+핸들 끌기)"
          onClick={() => void apply((s, r) => setNodeKind(s, r, "corner"))}
        >
          꺾은 점
        </button>
        <button type="button" disabled={!sel} title="핸들 없는 직선 점" onClick={() => void apply((s, r) => setNodeKind(s, r, "straight"))}>
          직선 점
        </button>
        <button type="button" disabled={!sel} title="점 삭제 (Delete)" onClick={() => void apply((s, r) => deleteNode(s, r), true)}>
          점 삭제
        </button>
        <button type="button" disabled={!sel} title="선택한 점에서 경로 열기 / 경로 닫기" onClick={() => void apply((s, r) => toggleClosed(s, r), true)}>
          {sel && subs[sel.sub]?.closed ? "경로 열기" : "경로 닫기"}
        </button>
        <button type="button" className="is-primary" onClick={() => usePointEdit.getState().finish()}>
          완료
        </button>
      </div>
    </div>
  );
}

const layer: CanvasLayerDef = {
  id: "point-edit",
  order: 140,
  Component: PathEditLayer,
};
export default layer;
