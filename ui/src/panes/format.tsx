import { boundsOf } from "../canvas/geometry.ts";
import { applyToSelection, groupSelection, selectionHasGroup, ungroupSelection } from "../editor/actions.ts";
import { editor, useEditor, useSelectedElements } from "../editor/store.ts";
import type { Border, Command, Element, Frame, Style } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ColorField } from "./background.tsx";
import type { PaneDef } from "./registry.ts";

const round = (v: number) => Math.round(v * 10) / 10;

/** 선택 요소들의 frame 을 한 번에 커밋 */
function setFrames(els: Element[], fn: (f: Frame) => Frame) {
  return editor().apply({ type: "setFrames", frames: els.map((e) => [e.id, fn(e.frame)]) });
}

function setStyles(fn: (s: Style) => Style) {
  return applyToSelection((el) => ({ type: "setStyle", elementId: el.id, style: fn(el.style) }) as Command);
}

/**
 * 서식 창: 선택 개체의 위치·크기·회전, 채우기, 선, 모서리, 투명도.
 * 여러 개를 고르면 위치·크기는 묶음 상자 기준이고 바꾸면 모두 같이 옮기고 늘린다.
 * 값은 입력을 마칠 때(Enter·포커스 이동) 커밋 1회 = Undo 1단계.
 */
function FormatPane() {
  const els = useSelectedElements();
  const theme = useEditor((s) => s.doc?.theme.colors);
  if (!els.length) return <div className="bg-pane bg-muted">개체를 선택하면 서식을 바꿀 수 있습니다.</div>;

  const multi = els.length > 1;
  const box = multi ? { ...boundsOf(els.map((e) => e.frame)), rotation: 0 } : els[0].frame;
  const first = els[0].style;

  /** 묶음 상자를 next 로 옮기고 늘린다 (요소 하나면 frame 그대로) */
  const setBox = (next: Partial<Frame>) => {
    if (!multi) return setFrames(els, (f) => ({ ...f, ...next }));
    const nb = { ...box, ...next };
    const sx = nb.w / Math.max(box.w, 1e-6);
    const sy = nb.h / Math.max(box.h, 1e-6);
    return setFrames(els, (f) => ({ ...f, x: nb.x + (f.x - box.x) * sx, y: nb.y + (f.y - box.y) * sy, w: f.w * sx, h: f.h * sy }));
  };

  const fillColor = first.fill.type === "solid" ? first.fill.color : null;
  const border = first.border;
  const setBorder = (b: Border | undefined) => setStyles((s) => ({ ...s, border: b }));

  return (
    <div className="bg-pane fmt-pane">
      <fieldset className="bg-kinds">
        <legend>{multi ? `위치·크기 (${els.length}개 묶음)` : "위치·크기"}</legend>
        <div className="fmt-grid">
          <RibbonNumber label="X" value={round(box.x)} onCommit={(x) => setBox({ x })} />
          <RibbonNumber label="Y" value={round(box.y)} onCommit={(y) => setBox({ y })} />
          <RibbonNumber label="너비" value={round(box.w)} min={1} onCommit={(w) => setBox({ w })} />
          <RibbonNumber label="높이" value={round(box.h)} min={1} onCommit={(h) => setBox({ h })} />
        </div>
        {!multi && <RibbonNumber label="회전" value={round(box.rotation)} min={-360} max={360} suffix="°" onCommit={(rotation) => setBox({ rotation })} />}
        <div className="bg-row">
          <button type="button" className="fmt-btn" disabled={!multi} onClick={() => groupSelection()}>
            그룹
          </button>
          <button type="button" className="fmt-btn" disabled={!selectionHasGroup()} onClick={() => ungroupSelection()}>
            그룹 해제
          </button>
        </div>
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>채우기</legend>
        <label>
          <input type="radio" name="fmt-fill" checked={first.fill.type === "none"} onChange={() => setStyles((s) => ({ ...s, fill: { type: "none" } }))} />
          채우기 없음
        </label>
        <label>
          <input
            type="radio"
            name="fmt-fill"
            checked={first.fill.type === "solid"}
            onChange={() => setStyles((s) => ({ ...s, fill: { type: "solid", color: fillColor ?? theme?.[1] ?? "#2563eb" } }))}
          />
          단색 채우기
        </label>
        {first.fill.type === "linearGradient" && <span className="bg-muted">그라데이션 (홈 탭에서 바꿀 수 있습니다)</span>}
        {fillColor && (
          <div className="bg-row">
            <span>색</span>
            <ColorField value={fillColor} onCommit={(color) => setStyles((s) => ({ ...s, fill: { type: "solid", color } }))} />
            <div className="bg-swatches">
              {theme?.map((c, i) => (
                <button key={i} type="button" className="swatch" style={{ background: c }} title={c} onClick={() => setStyles((s) => ({ ...s, fill: { type: "solid", color: c } }))} />
              ))}
            </div>
          </div>
        )}
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>선</legend>
        <label>
          <input type="checkbox" checked={!!border} onChange={(e) => setBorder(e.target.checked ? { width: 2, color: "#111827", style: "solid" } : undefined)} />
          선 표시
        </label>
        {border && (
          <>
            <div className="bg-row">
              <span>색</span>
              <ColorField value={border.color} onCommit={(color) => setBorder({ ...border, color })} />
              <select value={border.style} onChange={(e) => setBorder({ ...border, style: e.target.value as Border["style"] })}>
                <option value="solid">실선</option>
                <option value="dashed">파선</option>
                <option value="dotted">점선</option>
              </select>
            </div>
            <RibbonNumber label="두께" value={border.width} min={0} max={200} suffix="px" onCommit={(width) => setBorder({ ...border, width })} />
          </>
        )}
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>모양</legend>
        <RibbonNumber label="모서리" value={first.radius} min={0} max={2000} suffix="px" onCommit={(radius) => setStyles((s) => ({ ...s, radius }))} />
        <RibbonNumber
          label="투명도"
          value={Math.round((1 - first.opacity) * 100)}
          min={0}
          max={100}
          suffix="%"
          onCommit={(t) => setStyles((s) => ({ ...s, opacity: 1 - t / 100 }))}
        />
        <label>
          <input
            type="checkbox"
            checked={!!first.shadow}
            onChange={(e) =>
              setStyles((s) => ({ ...s, shadow: e.target.checked ? { x: 0, y: 12, blur: 32, spread: 0, color: "rgba(0,0,0,0.25)" } : undefined }))
            }
          />
          그림자
        </label>
      </fieldset>
    </div>
  );
}

const pane: PaneDef = { id: "format", title: "서식", Component: FormatPane, width: 280 };
export default pane;
