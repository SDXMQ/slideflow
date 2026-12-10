import { useEffect, useState } from "react";
import { Eye, Plus, Save, Trash2, X } from "lucide-react";
import { useSelectedElements } from "../editor/store.ts";
import type { Easing, MotionKeyframe } from "../model.ts";
import { findFx, setSelectionFx } from "./actions.ts";
import { newKeyframe } from "./presets.ts";

/**
 * 간단한 키프레임 편집기 (선택 요소 1개, 키프레임 2~4개).
 * 편집은 이 창 안의 임시 상태로 하고 "적용" 할 때 setEffects 1회로 커밋한다 (DESIGN §3).
 * "미리 보기" 는 캔버스의 해당 요소 DOM 을 Web Animations 로 잠깐 움직인다 (문서는 안 바뀜).
 */

interface Draft {
  durationMs: number;
  repeat: boolean;
  easing: Easing;
  frames: MotionKeyframe[];
}

const DEFAULT: Draft = {
  durationMs: 1500,
  repeat: false,
  easing: "ease-in-out",
  frames: [newKeyframe(0, { opacity: 0, x: -120 }), newKeyframe(1)],
};

const FIELDS: { key: keyof MotionKeyframe; label: string; scale?: number; step: number }[] = [
  { key: "offset", label: "시간%", scale: 100, step: 5 },
  { key: "x", label: "X", step: 10 },
  { key: "y", label: "Y", step: 10 },
  { key: "scale", label: "크기%", scale: 100, step: 5 },
  { key: "rotate", label: "회전°", step: 5 },
  { key: "opacity", label: "불투명%", scale: 100, step: 10 },
];

export function previewOnCanvas(elementId: string, d: Draft) {
  const el = document.querySelector<HTMLElement>(`.slide-render [data-el-id="${CSS.escape(elementId)}"]`);
  if (!el) return;
  const frames = [...d.frames]
    .sort((a, b) => a.offset - b.offset)
    .map((f) => ({ offset: f.offset, translate: `${f.x}px ${f.y}px`, scale: String(f.scale), rotate: `${f.rotate}deg`, opacity: f.opacity }));
  el.animate(frames, { duration: d.durationMs, easing: d.easing, iterations: d.repeat ? 2 : 1 });
}

export function KeyframeEditor() {
  const sel = useSelectedElements();
  const one = sel.length === 1 ? sel[0] : undefined;
  const existing = findFx(one, "keyframes");
  const [draft, setDraft] = useState<Draft>(DEFAULT);
  const [active, setActive] = useState(0);

  const sourceKey = `${one?.id}|${JSON.stringify(existing ?? null)}`;
  useEffect(() => {
    setDraft(existing ? { durationMs: existing.durationMs, repeat: existing.repeat, easing: existing.easing, frames: existing.frames } : DEFAULT);
    setActive(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  if (!one) return <div className="fx-pane-empty">키프레임을 편집할 요소를 하나 선택하세요.</div>;

  const setFrame = (i: number, key: keyof MotionKeyframe, v: number) =>
    setDraft((d) => ({ ...d, frames: d.frames.map((f, j) => (j === i ? { ...f, [key]: v } : f)) }));
  const sorted = () => ({ ...draft, frames: [...draft.frames].sort((a, b) => a.offset - b.offset) });

  const add = () => {
    if (draft.frames.length >= 4) return;
    const fs = [...draft.frames].sort((a, b) => a.offset - b.offset);
    // 가장 넓은 구간 가운데에 끼운다
    let at = 0;
    for (let i = 1; i < fs.length - 1; i++) if (fs[i + 1].offset - fs[i].offset > fs[at + 1].offset - fs[at].offset) at = i;
    const a = fs[at];
    const b = fs[at + 1] ?? a;
    const mid = (x: number, y: number) => Math.round(((x + y) / 2) * 100) / 100;
    const nf: MotionKeyframe = { offset: mid(a.offset, b.offset), x: mid(a.x, b.x), y: mid(a.y, b.y), scale: mid(a.scale, b.scale), rotate: mid(a.rotate, b.rotate), opacity: mid(a.opacity, b.opacity) };
    fs.splice(at + 1, 0, nf);
    setDraft({ ...draft, frames: fs });
    setActive(at + 1);
  };
  const remove = (i: number) => {
    if (draft.frames.length <= 2) return;
    setDraft({ ...draft, frames: draft.frames.filter((_, j) => j !== i) });
    setActive(0);
  };
  const apply = () => setSelectionFx("keyframes", () => ({ type: "keyframes", ...sorted() }));

  return (
    <div className="fx-kf">
      <div className="fx-kf-track" title="키프레임 위치">
        <div className="fx-kf-line" />
        {draft.frames.map((f, i) => (
          <button
            key={i}
            type="button"
            className={`fx-kf-dot${i === active ? " is-active" : ""}`}
            style={{ left: `${Math.min(1, Math.max(0, f.offset)) * 100}%` }}
            title={`${Math.round(f.offset * 100)}%`}
            onClick={() => setActive(i)}
          />
        ))}
      </div>

      <table className="fx-kf-table">
        <thead>
          <tr>
            {FIELDS.map((f) => (
              <th key={f.key}>{f.label}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {draft.frames.map((fr, i) => (
            <tr key={i} className={i === active ? "is-active" : undefined} onFocus={() => setActive(i)}>
              {FIELDS.map((f) => (
                <td key={f.key}>
                  <input
                    type="number"
                    step={f.step}
                    value={Math.round(fr[f.key] * (f.scale ?? 1) * 100) / 100}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v)) return;
                      let val = v / (f.scale ?? 1);
                      if (f.key === "offset" || f.key === "opacity") val = Math.min(1, Math.max(0, val));
                      setFrame(i, f.key, val);
                    }}
                  />
                </td>
              ))}
              <td>
                <button type="button" className="icon-btn" title="키프레임 삭제" disabled={draft.frames.length <= 2} onClick={() => remove(i)}>
                  <X size={12} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <button type="button" className="fx-kf-add" disabled={draft.frames.length >= 4} onClick={add}>
        <Plus size={14} /> 키프레임 추가 ({draft.frames.length}/4)
      </button>

      <div className="fx-kf-row">
        <label>
          길이
          <input type="number" min={100} max={20000} step={100} value={draft.durationMs} onChange={(e) => setDraft({ ...draft, durationMs: Math.max(100, Number(e.target.value) || 100) })} />
          ms
        </label>
        <label>
          <input type="checkbox" checked={draft.repeat} onChange={(e) => setDraft({ ...draft, repeat: e.target.checked })} /> 반복
        </label>
      </div>
      <div className="fx-kf-row">
        <label>
          속도 곡선
          <select value={draft.easing} onChange={(e) => setDraft({ ...draft, easing: e.target.value as Easing })}>
            <option value="linear">일정하게</option>
            <option value="ease">기본</option>
            <option value="ease-in">점점 빠르게</option>
            <option value="ease-out">점점 느리게</option>
            <option value="ease-in-out">부드럽게</option>
          </select>
        </label>
      </div>

      <div className="fx-kf-actions">
        <button type="button" onClick={() => previewOnCanvas(one.id, sorted())}>
          <Eye size={14} /> 미리 보기
        </button>
        <button type="button" className="is-primary" onClick={apply}>
          <Save size={14} /> 적용
        </button>
        <button type="button" disabled={!existing} onClick={() => setSelectionFx("keyframes", () => null)}>
          <Trash2 size={14} /> 제거
        </button>
      </div>
      <p className="fx-pane-note">X·Y 는 원래 위치에서의 이동량(px)입니다. 슬라이드 쇼·내보낸 HTML 에서 요소가 나타난 뒤 재생됩니다.</p>
    </div>
  );
}
