import { useEffect, useState } from "react";
import {
  BP_ORDER,
  responsiveOf,
  setResponsive,
  showViewport,
  toggleBreakpoint,
  updateBreakpoint,
  useActiveBreakpoint,
  useViewport,
  VIEWPORT_LABEL,
  type Viewport,
} from "../editor/breakpoint.ts";
import { useEditor, useSelectedElements } from "../editor/store.ts";
import type { Breakpoint, Element } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import type { PaneDef } from "./registry.ts";

/**
 * 반응형 창 (프론트엔드 모드): 태블릿·모바일 화면을 켜고 크기를 정한 뒤,
 * 그 화면을 미리보면서 개체마다 위치·크기·숨기기·CSS 를 따로 정한다. 내보내면 @media 규칙이 된다.
 */

function BreakpointSettings({ bp }: { bp: Breakpoint }) {
  return (
    <div className="fmt-grid">
      <RibbonNumber label="화면 너비 ≤" value={bp.maxWidth} min={200} max={4000} onCommit={(maxWidth) => void updateBreakpoint(bp.kind, { maxWidth })} />
      <RibbonNumber label="너비" value={bp.width} min={100} max={10000} onCommit={(width) => void updateBreakpoint(bp.kind, { width })} />
      <RibbonNumber label="높이" value={bp.height} min={100} max={10000} onCommit={(height) => void updateBreakpoint(bp.kind, { height })} />
    </div>
  );
}

function ElementOverrides({ el, bp }: { el: Element; bp: Breakpoint }) {
  const r = responsiveOf(el, bp.kind);
  const [css, setCss] = useState(r?.css ?? "");
  useEffect(() => setCss(r?.css ?? ""), [el.id, r?.css]);
  const label = VIEWPORT_LABEL[bp.kind];
  return (
    <fieldset className="bg-kinds">
      <legend>선택한 개체 · {label}</legend>
      <span className="bg-muted">캔버스에서 옮기거나 크기를 바꾸면 {label} 화면에만 적용돼요.</span>
      <label>
        <input type="checkbox" checked={!!r?.hidden} onChange={(e) => void setResponsive(el, bp.kind, { hidden: e.target.checked })} />
        {label} 화면에서 숨기기
      </label>
      <label className="web-field">
        <span>{label} 화면 CSS</span>
        <textarea
          className="code-input"
          value={css}
          spellCheck={false}
          placeholder="font-size: 32px;"
          onChange={(e) => setCss(e.target.value)}
          onBlur={() => css.trim() !== (r?.css ?? "") && void setResponsive(el, bp.kind, { css: css.trim() })}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </label>
      <div className="bg-row">
        <button type="button" className="fmt-btn" disabled={!r?.frame} onClick={() => void setResponsive(el, bp.kind, { frame: undefined })}>
          위치·크기 되돌리기
        </button>
        <button type="button" className="fmt-btn" disabled={!r} onClick={() => void setResponsive(el, bp.kind, null)}>
          {label} 재정의 모두 지우기
        </button>
      </div>
    </fieldset>
  );
}

function ResponsivePane() {
  const bps = useEditor((s) => s.doc?.breakpoints) ?? [];
  const viewport = useViewport((v) => v.viewport);
  const active = useActiveBreakpoint();
  const sel = useSelectedElements();
  const views: Viewport[] = ["desktop", ...BP_ORDER];
  return (
    <div className="bg-pane web-pane">
      <div className="bg-row">
        {views.map((v) => (
          <button key={v} type="button" className={`fmt-btn${viewport === v ? " is-on" : ""}`} aria-pressed={viewport === v} onClick={() => void showViewport(v)}>
            {VIEWPORT_LABEL[v]}
          </button>
        ))}
      </div>
      {BP_ORDER.map((kind) => {
        const bp = bps.find((b) => b.kind === kind);
        return (
          <fieldset key={kind} className="bg-kinds">
            <legend>{VIEWPORT_LABEL[kind]}</legend>
            <label>
              <input type="checkbox" checked={!!bp} onChange={(e) => void toggleBreakpoint(kind, e.target.checked)} />
              {VIEWPORT_LABEL[kind]} 화면 쓰기
            </label>
            {bp && <BreakpointSettings bp={bp} />}
          </fieldset>
        );
      })}
      {active && sel.length === 1 ? (
        <ElementOverrides el={sel[0]} bp={active} />
      ) : (
        <p className="bg-muted">
          {active ? "개체를 하나 고르면 이 화면에서만 숨기거나 CSS 를 더할 수 있어요." : "태블릿·모바일을 고르면 캔버스가 그 화면 크기로 바뀌고, 고친 위치·크기는 그 화면에만 적용돼요."} 웹으로
          내보내면 <code>@media (max-width)</code> 규칙이 됩니다.
        </p>
      )}
    </div>
  );
}

const pane: PaneDef = { id: "responsive", title: "반응형", Component: ResponsivePane, width: 340, level: "frontend" };
export default pane;
