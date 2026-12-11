import type { ReactNode } from "react";
import { useCurrentSlide, useEditor, useSelectedElements } from "../editor/store.ts";
import { tokensOf } from "../editor/tokens.ts";
import { insertFrame, isFrame, layoutTree, setFrameContent, setItemSizing, setLayout, unwrapFrame, wrapInFrame, type FrameElement } from "../editor/autolayout.ts";
import type { AutoLayout, Element, LayoutAlign, LayoutJustify, LayoutMode, LayoutTokens, SizeMode } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import type { PaneDef } from "./registry.ts";

/**
 * 오토 레이아웃 창 (프론트엔드 모드): 프레임의 방향·간격·정렬·여백·줄바꿈·열 수,
 * 그리고 프레임 안 개체의 너비·높이 방식(고정·내용에 맞춤·채우기).
 * 내보낸 웹에서는 같은 값이 CSS flex·grid 로 나간다.
 */

function Choice<T extends string>({ value, options, onPick }: { value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="bg-row">
      {options.map(([v, label]) => (
        <button key={v} type="button" className={`fmt-btn${v === value ? " is-on" : ""}`} aria-pressed={v === value} onClick={() => v !== value && onPick(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="bg-kinds">
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}

const MODES: [LayoutMode, string][] = [
  ["none", "없음"],
  ["row", "가로"],
  ["column", "세로"],
  ["grid", "격자"],
];
const JUSTIFY: [LayoutJustify, string][] = [
  ["start", "시작"],
  ["center", "가운데"],
  ["end", "끝"],
  ["spaceBetween", "양끝"],
];
const ALIGN: [LayoutAlign, string][] = [
  ["start", "시작"],
  ["center", "가운데"],
  ["end", "끝"],
];
const SIZES: [SizeMode, string][] = [
  ["fixed", "고정"],
  ["hug", "내용에 맞춤"],
  ["fill", "채우기"],
];

/** 간격 토큰 연결 (토큰이 있을 때만 보인다). 연결하면 숫자는 토큰 값을 따른다 */
function TokenSelect({ l, slot, label, set }: { l: AutoLayout; slot: keyof LayoutTokens; label: string; set: (patch: Partial<AutoLayout>) => void }) {
  const spacing = tokensOf(useEditor((s) => s.doc), "spacing");
  if (!spacing.length) return null;
  return (
    <label className="web-field">
      <span>{label} 토큰</span>
      <select value={l.tokens?.[slot] ?? ""} onChange={(e) => set({ tokens: { ...l.tokens, [slot]: e.target.value || undefined } })}>
        <option value="">직접 입력</option>
        {spacing.map((t) => (
          <option key={t.name} value={t.name}>
            {t.name} ({t.value}px)
          </option>
        ))}
      </select>
    </label>
  );
}

function FrameSettings({ el }: { el: FrameElement }) {
  const l = el.content.layout;
  const set = (patch: Partial<AutoLayout>) => void setLayout(el, patch);
  const bound = (slot: keyof LayoutTokens) => !!l.tokens?.[slot];
  const grid = l.mode === "grid";
  const pad = (i: number, v: number) => {
    const padding = [...l.padding] as AutoLayout["padding"];
    padding[i] = v;
    set({ padding });
  };
  return (
    <>
      <Group title="방향">
        <Choice value={l.mode} options={MODES} onPick={(mode) => set({ mode })} />
        {l.mode === "none" && <span className="bg-muted">레이아웃을 끄면 안의 개체를 자유롭게 놓을 수 있어요.</span>}
      </Group>
      {l.mode !== "none" && (
        <>
          <Group title="간격">
            <div className="fmt-grid">
              <RibbonNumber label={grid ? "열 간격" : "간격"} value={l.gap} min={0} max={10000} disabled={bound("gap")} onCommit={(gap) => set({ gap })} />
              {(grid || l.wrap) && (
                <RibbonNumber label={grid ? "행 간격" : "줄 간격"} value={l.crossGap} min={0} max={10000} disabled={bound("crossGap")} onCommit={(crossGap) => set({ crossGap })} />
              )}
            </div>
            <TokenSelect l={l} slot="gap" label={grid ? "열 간격" : "간격"} set={set} />
            {(grid || l.wrap) && <TokenSelect l={l} slot="crossGap" label={grid ? "행 간격" : "줄 간격"} set={set} />}
            {grid ? (
              <RibbonNumber label="열 수" value={l.columns} min={1} max={24} onCommit={(columns) => set({ columns })} />
            ) : (
              l.mode === "row" && (
                <label>
                  <input type="checkbox" checked={!!l.wrap} onChange={(e) => set({ wrap: e.target.checked })} />
                  넘치면 다음 줄로 (wrap)
                </label>
              )
            )}
          </Group>
          <Group title="안쪽 여백">
            <div className="fmt-grid">
              <RibbonNumber label="위" value={l.padding[0]} min={0} max={10000} disabled={bound("padding")} onCommit={(v) => pad(0, v)} />
              <RibbonNumber label="오른쪽" value={l.padding[1]} min={0} max={10000} disabled={bound("padding")} onCommit={(v) => pad(1, v)} />
              <RibbonNumber label="아래" value={l.padding[2]} min={0} max={10000} disabled={bound("padding")} onCommit={(v) => pad(2, v)} />
              <RibbonNumber label="왼쪽" value={l.padding[3]} min={0} max={10000} disabled={bound("padding")} onCommit={(v) => pad(3, v)} />
            </div>
            <TokenSelect l={l} slot="padding" label="여백 (네 방향)" set={set} />
          </Group>
          <Group title={grid ? "칸 안 가로 정렬" : l.mode === "row" ? "가로 정렬 (주축)" : "세로 정렬 (주축)"}>
            <Choice value={l.justify} options={grid ? JUSTIFY.slice(0, 3) : JUSTIFY} onPick={(justify) => set({ justify })} />
          </Group>
          <Group title={grid ? "칸 안 세로 정렬" : l.mode === "row" ? "세로 정렬 (교차축)" : "가로 정렬 (교차축)"}>
            <Choice value={l.align} options={ALIGN} onPick={(align) => set({ align })} />
          </Group>
        </>
      )}
      <label>
        <input type="checkbox" checked={!!el.content.clip} onChange={(e) => void setFrameContent(el, { clip: e.target.checked })} />
        밖으로 나간 내용 자르기 (overflow: hidden)
      </label>
    </>
  );
}

function Sizing({ els, inFlow, frame }: { els: Element[]; inFlow: boolean; frame: boolean }) {
  const same = (pick: (e: Element) => SizeMode) => (els.every((e) => pick(e) === pick(els[0])) ? pick(els[0]) : ("" as SizeMode));
  const w = same((e) => e.web?.item?.width ?? "fixed");
  const h = same((e) => e.web?.item?.height ?? "fixed");
  // 채우기는 프레임 안에서만, 내용에 맞춤은 오토 레이아웃 프레임에만 뜻이 있다
  const opts = SIZES.filter(([v]) => (v === "fill" ? inFlow : v === "hug" ? frame : true));
  if (opts.length < 2) return null;
  return (
    <Group title="크기 방식">
      <span>너비</span>
      <Choice value={w} options={opts} onPick={(width) => void setItemSizing(els, { width })} />
      <span>높이</span>
      <Choice value={h} options={opts} onPick={(height) => void setItemSizing(els, { height })} />
    </Group>
  );
}

function AutoLayoutPane() {
  const slide = useCurrentSlide();
  const els = useSelectedElements();
  const tree = layoutTree(slide);
  const frame = els.length === 1 && isFrame(els[0]) ? els[0] : null;
  const inFlow = els.length > 0 && els.every((e) => tree.parent.has(e.id));
  const allFrames = els.length > 0 && els.every((e) => isFrame(e) && e.content.layout.mode !== "none");
  const canWrap = els.length > 0 && els.some((e) => !tree.parent.has(e.id));

  return (
    <div className="bg-pane web-pane">
      <div className="bg-row">
        <button type="button" className="fmt-btn" onClick={() => void insertFrame("row")} title="빈 오토 레이아웃 프레임을 넣습니다">
          프레임 넣기
        </button>
        <button type="button" className="fmt-btn" disabled={!canWrap} onClick={() => void wrapInFrame()} title="선택한 개체를 오토 레이아웃 프레임으로 묶습니다">
          프레임으로 묶기
        </button>
        {frame && (
          <button type="button" className="fmt-btn" onClick={() => void unwrapFrame(frame.id)} title="프레임만 지우고 안의 개체는 남깁니다">
            프레임 풀기
          </button>
        )}
      </div>
      {els.length === 0 && <span className="bg-muted">프레임을 선택하면 방향·간격·정렬을, 프레임 안 개체를 선택하면 크기 방식을 정할 수 있어요.</span>}
      {frame && <FrameSettings el={frame} />}
      {els.length > 0 && <Sizing els={els} inFlow={inFlow} frame={allFrames} />}
      {inFlow && <span className="bg-muted">프레임 안 개체는 끌어 놓으면 순서가 바뀝니다.</span>}
    </div>
  );
}

const pane: PaneDef = { id: "autolayout", title: "오토 레이아웃", Component: AutoLayoutPane, width: 300, level: "frontend" };
export default pane;
