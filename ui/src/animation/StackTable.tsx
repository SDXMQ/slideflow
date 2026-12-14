import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { addAnimItem, animMenu } from "./menu.ts";
import { useAnimRec } from "./record.ts";
import { commitTimeline, elementLabel, presetInfo, slideSequence, timeline, triggerLabel, useAnimSel, type TimedItem } from "./sequence.ts";
import type { ContextMenuItem } from "../shell/ContextMenu.tsx";
import { editor, useCurrentSlide } from "../editor/store.ts";
import { previewAnimations } from "../slideshow/preview.ts";

const COL = 132;
const LABEL = 92;
const ROW = 22;
const SNAP = 50;

const hov = (id: string) => ({
  onPointerEnter: () => useAnimRec.getState().setHover(id),
  onPointerLeave: () => useAnimRec.getState().setHover(null),
});

const keyOf = (it: { elementId: string; index: number }) => `${it.elementId}:${it.index}`;

/**
 * 요소 × 클릭 표. 행 = 요소, 열 = 슬라이드 시작·클릭 1·2·3…
 * 칸 안의 칩 = 효과 하나, 막대 위치·길이 = 시작 시각·재생 시간. 겹치면 함께, 계단이면 차례로.
 * - 칩을 다른 열로 끌면 그 클릭으로, 같은 칸에서 좌우로 끌면 지연이 바뀐다
 * - 칩 오른쪽 끝을 끌면 재생 시간
 * - 행에 마우스를 올리면 캔버스에 그 요소가 표시되고, 열 머리를 누르면 그 클릭을 미리 본다
 */
export function StackTable({ onMenu }: { onMenu: (x: number, y: number, items: ContextMenuItem[]) => void }) {
  const slide = useCurrentSlide();
  const sel = useAnimSel((s) => s.sel);
  const all = timeline(slideSequence(slide));
  // 트리거 효과(요소를 누를 때)는 클릭 열이 없으므로 표 아래에 따로 보인다
  const items = all.filter((it) => it.step >= 0);
  const trig = all.filter((it) => it.step < 0);
  const gridRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<Record<string, { step: number; start: number; dur: number }>>({});
  const drag = useRef<{
    key: string;
    mode: "move" | "dur";
    grab: number;
    x0: number;
    moved: boolean;
  } | null>(null);

  if (!slide) return null;
  const view = items.map((it) => ({ ...it, ...(over[keyOf(it)] ?? {}) }));
  const maxStep = Math.max(0, ...view.map((it) => it.step));
  const cols = maxStep + 2; // 시작 + 클릭들 + 새 클릭
  const stepLen = (s: number) => Math.max(0, ...view.filter((it) => it.step === s).map((it) => it.start + it.dur));
  const span = Math.max(1200, ...Array.from({ length: cols }, (_, s) => stepLen(s)));
  const pxPerMs = (COL - 14) / span;
  const rows = slide.elements.filter((e) => view.some((it) => it.elementId === e.id));

  const pointToCell = (clientX: number) => {
    const r = gridRef.current!.getBoundingClientRect();
    const x = clientX - r.left - LABEL + gridRef.current!.scrollLeft;
    const step = Math.max(0, Math.min(cols - 1, Math.floor(x / COL)));
    return { step, x: x - step * COL - 6 };
  };
  const snap = (ms: number, it: TimedItem) => {
    // 같은 단계의 다른 칩 시작·끝에 붙인다
    const near = view.filter((o) => o.step === it.step && keyOf(o) !== keyOf(it)).flatMap((o) => [o.start, o.start + o.dur]);
    for (const n of [0, ...near]) if (Math.abs(n - ms) * pxPerMs < 6) return n;
    return Math.max(0, Math.round(ms / SNAP) * SNAP);
  };

  const down = (e: React.PointerEvent, it: TimedItem, mode: "move" | "dur") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const cell = pointToCell(e.clientX);
    drag.current = {
      key: keyOf(it),
      mode,
      grab: cell.x / pxPerMs - it.start,
      x0: e.clientX,
      moved: false,
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent, it: TimedItem) => {
    const d = drag.current;
    if (!d || d.key !== keyOf(it)) return;
    if (Math.abs(e.clientX - d.x0) > 3) d.moved = true;
    if (!d.moved) return;
    const cell = pointToCell(e.clientX);
    const cur = view.find((v) => keyOf(v) === d.key)!;
    if (d.mode === "move") {
      const step = cell.step;
      const start = snap(cell.x / pxPerMs - d.grab, { ...cur, step });
      setOver({ [d.key]: { step, start, dur: cur.dur } });
    } else {
      const end = snap(cell.x / pxPerMs, cur);
      setOver({
        [d.key]: {
          step: cur.step,
          start: cur.start,
          dur: Math.max(SNAP, end - cur.start),
        },
      });
    }
  };
  const up = async (it: TimedItem) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      setOver({});
      useAnimSel.getState().setSel({ elementId: it.elementId, index: it.index });
      editor().setSelection([it.elementId]);
      return;
    }
    await commitTimeline(slide, [...view, ...trig]);
    setOver({});
  };

  return (
    <div className="st-wrap">
      <div className="st-grid" ref={gridRef} style={{ gridTemplateColumns: `${LABEL}px repeat(${cols}, ${COL}px)` }}>
        <div className="st-corner">요소</div>
        {Array.from({ length: cols }, (_, s) => (
          <button
            key={s}
            type="button"
            className={`st-head${s === cols - 1 ? " is-new" : ""}`}
            disabled={s === cols - 1 || (s === 0 && stepLen(0) === 0)}
            title={
              s === 0 ? "슬라이드가 시작될 때 자동으로 재생 (눌러서 미리 보기)" : s === cols - 1 ? "칩을 여기로 끌면 새 클릭이 됩니다" : `클릭 ${s} 미리 보기`
            }
            onClick={() => previewAnimations(s)}
          >
            {s === 0 ? "시작" : s === cols - 1 ? "+ 새 클릭" : `클릭 ${s}`}
          </button>
        ))}
        {rows.map((el) => {
          const mine = view.filter((it) => it.elementId === el.id);
          return (
            <div key={el.id} className="st-row">
              <div
                className="st-label"
                title={`${elementLabel(el)} (우클릭: 효과 추가)`}
                onClick={() => editor().setSelection([el.id])}
                onContextMenu={(e) => {
                  e.preventDefault();
                  editor().setSelection([el.id]);
                  onMenu(e.clientX, e.clientY, addAnimItem([el.id]).children!);
                }}
                {...hov(el.id)}
              >
                <span>{elementLabel(el)}</span>
                <button
                  type="button"
                  className="st-add"
                  title="이 요소에 효과 하나 더 추가 (겹치기)"
                  onClick={(e) => {
                    e.stopPropagation();
                    editor().setSelection([el.id]);
                    const r = e.currentTarget.getBoundingClientRect();
                    onMenu(r.left, r.bottom, addAnimItem([el.id]).children!);
                  }}
                >
                  <Plus size={11} />
                </button>
              </div>
              {Array.from({ length: cols }, (_, s) => {
                const chips = mine.filter((it) => it.step === s);
                return (
                  <div key={s} className="st-cell" style={{ height: Math.max(1, chips.length) * ROW + 6 }} {...hov(el.id)}>
                    {chips.map((it, k) => {
                      const info = presetInfo(it.anim.preset, it.anim);
                      const active = sel?.elementId === it.elementId && sel.index === it.index;
                      return (
                        <div
                          key={keyOf(it)}
                          className={`st-chip is-${info.kind}${active ? " is-active" : ""}${over[keyOf(it)] ? " is-drag" : ""}`}
                          style={{
                            left: 6 + it.start * pxPerMs,
                            width: Math.max(16, it.dur * pxPerMs),
                            top: 3 + k * ROW,
                          }}
                          title={`${info.label} · 시작 ${(it.start / 1000).toFixed(2)}초 · ${(it.dur / 1000).toFixed(2)}초`}
                          onPointerDown={(e) => down(e, it, "move")}
                          onPointerMove={(e) => move(e, it)}
                          onPointerUp={() => void up(it)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onMenu(e.clientX, e.clientY, animMenu(it));
                          }}
                        >
                          <span>{info.label}</span>
                          <i className="st-end" onPointerDown={(e) => down(e, it, "dur")} onPointerMove={(e) => move(e, it)} onPointerUp={() => void up(it)} />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {trig.length > 0 && (
        <div className="st-trig">
          {trig.map((it) => {
            const info = presetInfo(it.anim.preset, it.anim);
            const active = sel?.elementId === it.elementId && sel.index === it.index;
            return (
              <button
                key={keyOf(it)}
                type="button"
                className={`st-trig-row${active ? " is-active" : ""}`}
                onClick={() => {
                  useAnimSel.getState().setSel({ elementId: it.elementId, index: it.index });
                  editor().setSelection([it.elementId]);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onMenu(e.clientX, e.clientY, animMenu(it));
                }}
              >
                <span className={`st-chip-dot is-${info.kind}`} />
                <b>{triggerLabel(slide, it.anim)}</b> → {elementLabel(it.element)} {info.label}
              </button>
            );
          })}
        </div>
      )}
      {rows.length === 0 && trig.length === 0 && (
        <p className="anim-empty">
          이 슬라이드에는 애니메이션이 없습니다. 요소를 고르고 애니메이션 탭에서 효과를 넣거나, 움직임 녹화를 켜고 요소를 끌어 보세요.
        </p>
      )}
    </div>
  );
}
