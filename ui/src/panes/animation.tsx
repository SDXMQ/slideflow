import { useState } from "react";
import { Circle, Clock, Copy, LayoutGrid, List, MousePointerClick, Play, Plus, ScanEye, Trash2, Link2, Zap } from "lucide-react";
import { addAnimItem, AFTERS, animMenu, REPEATS, repeatIndex } from "../animation/menu.ts";
import { ContextMenu, type ContextMenuItem, type ContextMenuState } from "../shell/ContextMenu.tsx";
import { useAnimRec } from "../animation/record.ts";
import { StackTable } from "../animation/StackTable.tsx";
import { duplicateSlide } from "../editor/actions.ts";
import { autoMatchMorph } from "../effects/actions.ts";
import {
  deleteAnim,
  elementLabel,
  paragraphCount,
  KIND_ICON,
  presetInfo,
  reorder,
  slideSequence,
  TRIGGERS,
  triggerChoices,
  triggerKey,
  triggerLabel,
  triggerPatch,
  updateAnim,
  useAnimSel,
  type SeqItem,
} from "../animation/sequence.ts";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import type { AnimSequence, AnimTrigger } from "../model.ts";
import { RibbonNumber, RibbonSelect } from "../ribbon/components.tsx";
import { previewAnimations } from "../slideshow/preview.ts";
import type { PaneDef } from "./registry.ts";

const TRIGGER_ICON = { "on-click": MousePointerClick, "with-previous": Link2, "after-previous": Clock } as const;

/**
 * 애니메이션 창: 현재 슬라이드의 모든 애니메이션을 재생 순서대로 보여 준다.
 * 행을 끌어 요소를 가로질러 순서 변경, 삭제, 시작/재생 시간/지연 편집.
 */
function AnimationPane() {
  const slide = useCurrentSlide();
  const sel = useAnimSel((s) => s.sel);
  const seq = slideSequence(slide);
  const [view, setView] = useState<"table" | "list">("table");
  const recording = useAnimRec((r) => r.recording);
  const [drag, setDrag] = useState<number | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const isSel = (it: SeqItem) => sel?.elementId === it.elementId && sel.index === it.index;
  const cur = seq.find(isSel);
  const selection = useEditor((s) => s.selection);
  const selHasAnim = seq.some((it) => selection.includes(it.elementId));
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const openMenu = (x: number, y: number, items: ContextMenuItem[]) => items.length && setMenu({ x, y, items });

  const choose = (it: SeqItem) => {
    useAnimSel.getState().setSel({ elementId: it.elementId, index: it.index });
    editor().setSelection([it.elementId]);
  };

  return (
    <div className="anim-pane">
      <div className="anim-pane-bar">
        <button type="button" className="anim-play" disabled={!seq.length} onClick={() => previewAnimations()}>
          <Play size={14} /> 모두 재생
        </button>
        <button
          type="button"
          className="anim-play"
          title="캔버스에서 선택한 개체의 애니메이션만 재생합니다"
          disabled={!selHasAnim}
          onClick={() => previewAnimations(undefined, selection)}
        >
          <ScanEye size={14} /> 선택만
        </button>
        <button
          type="button"
          className={`anim-play anim-rec${recording ? " is-on" : ""}`}
          title="켜고 캔버스에서 요소를 끌거나 크기·각도를 바꾸면, 요소는 그대로 두고 그 자리로 가는 움직임이 다음 클릭에 더해집니다"
          onClick={() => useAnimRec.getState().setRecording(!recording)}
        >
          <Circle size={12} /> {recording ? "녹화 끄기" : "움직임 녹화"}
        </button>
        <button
          type="button"
          className="anim-play"
          title="이 슬라이드를 복제해 '뒤 상태'를 만들고, 넘어갈 때 같은 요소끼리 부드럽게 바뀌게(모프) 합니다. 복제된 슬라이드에서 요소를 옮기고 바꾸세요."
          onClick={async () => {
            await duplicateSlide();
            await autoMatchMorph();
          }}
        >
          <Copy size={13} /> 전후 상태
        </button>
        <button
          type="button"
          className="anim-play"
          title="선택한 개체에 효과를 하나 더 붙입니다 (기존 효과는 그대로 두고 겹치기)"
          disabled={!selection.length}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            openMenu(r.left, r.bottom, addAnimItem().children!);
          }}
        >
          <Plus size={13} /> 효과 추가
        </button>
        <span className="anim-view">
          <button type="button" className={view === "table" ? "is-on" : ""} title="요소 × 클릭 표" onClick={() => setView("table")}>
            <LayoutGrid size={14} />
          </button>
          <button type="button" className={view === "list" ? "is-on" : ""} title="순서 목록 (카드)" onClick={() => setView("list")}>
            <List size={14} />
          </button>
        </span>
      </div>
      {view === "table" && <StackTable onMenu={openMenu} />}
      {view === "list" && seq.length === 0 && (
        <p className="anim-empty">이 슬라이드에는 애니메이션이 없습니다. 요소를 선택하고 애니메이션 탭에서 효과를 고르세요.</p>
      )}
      {view === "list" && (
        <ol className="anim-list" onDragLeave={() => setDrop(null)}>
          {seq.map((it, i) => {
            const info = presetInfo(it.anim.preset, it.anim);
            const Kind = KIND_ICON[info.kind];
            const trig = it.step < 0;
            const Trig = trig ? Zap : TRIGGER_ICON[it.anim.trigger];
            const newStep = it.anim.trigger === "on-click" && !trig;
            const header = trig && (!seq[i - 1] || triggerKey(seq[i - 1].anim) !== triggerKey(it.anim));
            return (
              <li
                key={`${it.elementId}:${it.index}`}
                data-trigger-head={header ? `트리거: ${triggerLabel(slide, it.anim)}` : undefined}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openMenu(e.clientX, e.clientY, animMenu(it));
                }}
                className={`anim-row${isSel(it) ? " is-selected" : ""}${header ? " has-trig-head" : ""}${drop === i ? " drop-before" : ""}${drop === i + 1 && i === seq.length - 1 ? " drop-after" : ""}`}
                draggable
                onDragStart={(e) => {
                  setDrag(i);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  if (drag === null) return;
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  setDrop(e.clientY < r.top + r.height / 2 ? i : i + 1);
                }}
                onDragEnd={() => {
                  setDrag(null);
                  setDrop(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (drag !== null && drop !== null) reorder(drag, drop > drag ? drop - 1 : drop);
                  setDrag(null);
                  setDrop(null);
                }}
                onClick={() => choose(it)}
              >
                <span className="anim-step">{newStep ? it.step : ""}</span>
                <Trig size={13} className="anim-trig" />
                <Kind size={15} className={`anim-kind is-${info.kind}`} />
                <span className="anim-name">
                  <b>{elementLabel(it.element)}</b>
                  <small>{info.label}</small>
                </span>
                <button
                  type="button"
                  className="anim-del"
                  title="삭제"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteAnim(it);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {cur && (
        <div className="anim-edit">
          <label>
            <span>시작</span>
            <RibbonSelect value={cur.anim.trigger} width={150} options={TRIGGERS} onChange={(v) => updateAnim({ trigger: v as AnimTrigger }, cur)} />
          </label>
          <label>
            <span>트리거</span>
            <RibbonSelect
              value={triggerKey(cur.anim)}
              width={150}
              options={[
                { value: "", label: "클릭 순서대로" },
                ...triggerChoices(slide, cur.elementId).map((c) => ({ value: c.value, label: c.mark ? `${c.label}에 닿을 때` : c.label })),
              ]}
              onChange={(v) => updateAnim(triggerPatch(v), cur)}
            />
          </label>
          <label>
            <span>반복</span>
            <RibbonSelect
              value={String(repeatIndex(cur.anim))}
              width={150}
              options={REPEATS.map((r, i) => ({ value: String(i), label: r.label }))}
              onChange={(v) => updateAnim(REPEATS[Number(v)].patch, cur)}
            />
          </label>
          <label>
            <span>애니메이션 후</span>
            <RibbonSelect
              value={cur.anim.after ?? ""}
              width={150}
              options={AFTERS.map((x) => ({ value: x.value ?? "", label: x.label }))}
              onChange={(v) => updateAnim({ after: (v || undefined) as typeof cur.anim.after }, cur)}
            />
          </label>
          {cur.element.content.type === "text" && (
            <label>
              <span>텍스트</span>
              <RibbonSelect
                value={cur.anim.sequence ?? "as-one"}
                width={150}
                options={[
                  { value: "as-one", label: "한 번에" },
                  ...(paragraphCount(cur.element) > 1 ? [{ value: "by-paragraph", label: "단락별로" }] : []),
                  { value: "by-word", label: "단어 단위로" },
                  { value: "by-letter", label: "글자 단위로" },
                ]}
                onChange={(v) => updateAnim({ sequence: v === "as-one" ? undefined : (v as AnimSequence) }, cur)}
              />
            </label>
          )}
          <label className="anim-check">
            <input type="checkbox" checked={!!cur.anim.rewind} onChange={(e) => updateAnim({ rewind: e.target.checked || undefined }, cur)} />
            <span>재생 후 되감기</span>
          </label>
          <RibbonNumber
            label="재생 시간"
            value={cur.anim.durationMs / 1000}
            min={0.05}
            max={60}
            step={0.05}
            suffix="초"
            onCommit={(v) => updateAnim({ durationMs: Math.round(v * 1000) }, cur)}
          />
          {cur.anim.to && (
            <RibbonNumber
              label="투명도"
              value={Math.round(cur.anim.to.opacity * 100)}
              min={0}
              max={100}
              step={5}
              suffix="%"
              onCommit={(v) => updateAnim({ to: { ...cur.anim.to!, opacity: Math.max(0, Math.min(1, v / 100)) } }, cur)}
            />
          )}
          <RibbonNumber
            label="지연"
            value={cur.anim.delayMs / 1000}
            min={0}
            max={60}
            step={0.05}
            suffix="초"
            onCommit={(v) => updateAnim({ delayMs: Math.round(v * 1000) }, cur)}
          />
        </div>
      )}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

const pane: PaneDef = { id: "animation", title: "애니메이션 창", width: 420, Component: AnimationPane };
export default pane;
