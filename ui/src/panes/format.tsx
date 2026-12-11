import { useState } from "react";
import { boundsOf } from "../canvas/geometry.ts";
import { applyToSelection, groupSelection, selectionHasGroup, ungroupSelection } from "../editor/actions.ts";
import { useIsAdvanced } from "../editor/mode.ts";
import { editor, useEditor, useSelectedElements } from "../editor/store.ts";
import type { Anchor, AnchorX, AnchorY, Border, Command, Element, Frame, GradientStop, Shadow, Style } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ColorField } from "./background.tsx";
import { cssRules, joinColor, splitColor } from "./css.ts";
import { CSS_SHAPES } from "../shapes/catalog.ts";
import { ShapeSection } from "../shapes/ShapeSection.tsx";
import { TextBoxSection } from "./TextBoxSection.tsx";
import type { PaneDef } from "./registry.ts";

const round = (v: number) => Math.round(v * 10) / 10;

/** 사각형·타원 말고 SVG 로 그리는 도형 (모서리 반경 대신 조절값을 쓴다) */
const svgShape = (el: Element) => el.content.type === "shape" && !CSS_SHAPES.has(el.content.shape);

/** 선택 요소들의 frame 을 한 번에 커밋 */
function setFrames(els: Element[], fn: (f: Frame) => Frame) {
  return editor().apply({ type: "setFrames", frames: els.map((e) => [e.id, fn(e.frame)]) });
}

const ANCHOR_X: [AnchorX, string][] = [
  ["left", "왼쪽"],
  ["center", "가운데"],
  ["right", "오른쪽"],
  ["stretch", "양쪽 (늘이기)"],
];
const ANCHOR_Y: [AnchorY, string][] = [
  ["top", "위"],
  ["middle", "가운데"],
  ["bottom", "아래"],
  ["stretch", "위아래 (늘이기)"],
];

/** 가운데·가운데는 절대 위치와 같으므로 null 로 저장한다 */
function setAnchors(next: (a: Anchor) => Anchor) {
  return applyToSelection((el) => {
    const a = next(el.anchor ?? { x: "center", y: "middle" });
    return { type: "setAnchor", elementId: el.id, anchor: a.x === "center" && a.y === "middle" ? null : a } as Command;
  });
}

/**
 * 쉬운 모드에서는 보이지 않는 설정이 이 개체에 들어 있는지 (있으면 서식 창에 안내를 띄운다).
 * 모드는 보이는 것만 바꾸므로, 숨은 설정 때문에 개체가 예상과 다르게 보일 때 이유를 알려 준다.
 */
export function advancedSettingsOf(el: Element): string[] {
  const out: string[] = [];
  if (el.anchor) out.push("화면비 위치 기준");
  if (el.style.blur > 0) out.push("흐림");
  if (el.style.backdropBlur > 0) out.push("배경 흐림");
  if (el.effects.length) out.push("효과");
  if (el.interactions?.length || el.startHidden) out.push("인터랙션");
  return out;
}

function setStyles(fn: (s: Style) => Style) {
  return applyToSelection((el) => ({ type: "setStyle", elementId: el.id, style: fn(el.style) }) as Command);
}

/**
 * 서식 창: 선택 개체의 위치·크기·회전, 채우기, 선, 모서리, 투명도.
 * 쉬운 모드에서는 "화면비가 다를 때 위치" 같은 세부 설정을 숨기고, 숨은 설정이 있으면 안내를 띄운다.
 * 여러 개를 고르면 위치·크기는 묶음 상자 기준이고 바꾸면 모두 같이 옮기고 늘린다.
 * 값은 입력을 마칠 때(Enter·포커스 이동) 커밋 1회 = Undo 1단계.
 */
function FormatPane() {
  const els = useSelectedElements();
  const advanced = useIsAdvanced();
  const theme = useEditor((s) => s.doc?.theme.colors);
  const fit = useEditor((s) => s.doc?.show?.fit ?? "letterbox");
  if (!els.length) return <div className="bg-pane bg-muted">개체를 선택하면 서식을 바꿀 수 있습니다.</div>;

  const multi = els.length > 1;
  const box = multi ? { ...boundsOf(els.map((e) => e.frame)), rotation: 0 } : els[0].frame;
  const first = els[0].style;
  const anchor = els[0].anchor ?? { x: "center", y: "middle" };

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
  const hidden = advanced ? [] : [...new Set(els.flatMap(advancedSettingsOf))];

  return (
    <div className="bg-pane fmt-pane">
      {hidden.length > 0 && (
        <div className="fmt-hidden-note" role="note">
          <span>고급 설정이 적용되어 있어요: {hidden.join(", ")}</span>
          <button type="button" className="fmt-btn" onClick={() => editor().setMode("advanced")}>
            고급 모드로 보기
          </button>
        </div>
      )}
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

      {advanced && (
        <fieldset className="bg-kinds">
          <legend>화면비가 다를 때 위치</legend>
          <div className="bg-row">
            <span>가로</span>
            <select value={anchor.x} onChange={(e) => setAnchors((a) => ({ ...a, x: e.target.value as AnchorX }))}>
              {ANCHOR_X.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="bg-row">
            <span>세로</span>
            <select value={anchor.y} onChange={(e) => setAnchors((a) => ({ ...a, y: e.target.value as AnchorY }))}>
              {ANCHOR_Y.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <label title="쇼와 내보낸 HTML 에서 검은 여백 없이 화면을 채웁니다 (문서 전체 설정)">
            <input
              type="checkbox"
              checked={fit === "fill"}
              onChange={(e) => {
                const show = editor().doc?.show ?? { loopUntilEsc: false };
                editor().apply({ type: "setShowSettings", show: { ...show, fit: e.target.checked ? "fill" : "letterbox" } });
              }}
            />
            화면 채우기로 보기
          </label>
          <span className="bg-muted">
            {fit === "fill"
              ? "가운데는 슬라이드 비율 영역 안의 절대 위치이고, 왼쪽·오른쪽·위·아래는 화면 가장자리에서 같은 거리를 지킵니다."
              : "화면 채우기를 켜면 휴대폰·울트라와이드처럼 비율이 다른 화면에서 이 기준대로 자리를 잡습니다."}
          </span>
        </fieldset>
      )}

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
        {advanced ? (
          <label>
            <input
              type="radio"
              name="fmt-fill"
              checked={first.fill.type === "linearGradient"}
              onChange={() =>
                setStyles((s) => ({
                  ...s,
                  fill: {
                    type: "linearGradient",
                    angle: 135,
                    stops: [
                      { color: fillColor ?? theme?.[1] ?? "#2563eb", offset: 0 },
                      { color: theme?.[2] ?? "#7c3aed", offset: 1 },
                    ],
                  },
                }))
              }
            />
            그라데이션
          </label>
        ) : (
          first.fill.type === "linearGradient" && <span className="bg-muted">그라데이션 (고급 모드에서 바꿀 수 있습니다)</span>
        )}
        {advanced && first.fill.type === "linearGradient" && <GradientEditor angle={first.fill.angle} stops={first.fill.stops} />}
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

      <ShapeSection els={els} />
      <TextBoxSection els={els} />

      <fieldset className="bg-kinds">
        <legend>모양</legend>
        {!els.every(svgShape) && (
          <RibbonNumber label="모서리" value={first.radius} min={0} max={2000} suffix="px" onCommit={(radius) => setStyles((s) => ({ ...s, radius }))} />
        )}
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
        {advanced && first.shadow && <ShadowEditor shadow={first.shadow} />}
      </fieldset>

      {advanced && (
        <fieldset className="bg-kinds">
          <legend>흐림</legend>
          <RibbonNumber label="개체 흐림" value={first.blur} min={0} max={200} suffix="px" onCommit={(blur) => setStyles((s) => ({ ...s, blur }))} />
          <RibbonNumber
            label="뒤 배경 흐림"
            value={first.backdropBlur}
            min={0}
            max={200}
            suffix="px"
            onCommit={(backdropBlur) => setStyles((s) => ({ ...s, backdropBlur }))}
          />
          <span className="bg-muted">뒤 배경 흐림은 채우기가 반투명할 때 유리처럼 보입니다.</span>
        </fieldset>
      )}

      {advanced && <CopyCss els={els} />}
    </div>
  );
}

/** 그라데이션: 각도와 처음·끝 색 (가운데 색이 있으면 그대로 둔다) */
function GradientEditor({ angle, stops }: { angle: number; stops: GradientStop[] }) {
  const firstStop = stops[0] ?? { color: "#ffffff", offset: 0 };
  const lastStop = stops[stops.length - 1] ?? { color: "#000000", offset: 1 };
  const set = (next: { angle?: number; from?: string; to?: string }) =>
    setStyles((s) => {
      if (s.fill.type !== "linearGradient") return s;
      const list = s.fill.stops.length >= 2 ? [...s.fill.stops] : [firstStop, lastStop];
      if (next.from) list[0] = { ...list[0], color: next.from };
      if (next.to) list[list.length - 1] = { ...list[list.length - 1], color: next.to };
      return { ...s, fill: { type: "linearGradient", angle: next.angle ?? s.fill.angle, stops: list } };
    });
  return (
    <>
      <RibbonNumber label="각도" value={angle} min={-360} max={360} suffix="°" onCommit={(a) => set({ angle: a })} />
      <div className="bg-row">
        <span>시작</span>
        <ColorField value={firstStop.color} onCommit={(from) => set({ from })} />
        <span>끝</span>
        <ColorField value={lastStop.color} onCommit={(to) => set({ to })} />
      </div>
    </>
  );
}

/** 그림자 세부: 위치·번짐·퍼짐·색·진하기 */
function ShadowEditor({ shadow }: { shadow: Shadow }) {
  const { hex, alpha } = splitColor(shadow.color);
  const set = (next: Partial<Shadow>) => setStyles((s) => (s.shadow ? { ...s, shadow: { ...s.shadow, ...next } } : s));
  return (
    <>
      <div className="fmt-grid">
        <RibbonNumber label="가로" value={shadow.x} min={-500} max={500} suffix="px" onCommit={(x) => set({ x })} />
        <RibbonNumber label="세로" value={shadow.y} min={-500} max={500} suffix="px" onCommit={(y) => set({ y })} />
        <RibbonNumber label="번짐" value={shadow.blur} min={0} max={500} suffix="px" onCommit={(blur) => set({ blur })} />
        <RibbonNumber label="퍼짐" value={shadow.spread} min={-500} max={500} suffix="px" onCommit={(spread) => set({ spread })} />
      </div>
      <div className="bg-row">
        <span>색</span>
        <ColorField value={hex} onCommit={(c) => set({ color: joinColor(c, alpha) })} />
        <RibbonNumber label="진하기" value={Math.round(alpha * 100)} min={0} max={100} suffix="%" onCommit={(a) => set({ color: joinColor(hex, a / 100) })} />
      </div>
    </>
  );
}

/** 선택 개체의 CSS 를 클립보드로 (웹으로 옮길 때) */
function CopyCss({ els }: { els: Element[] }) {
  const [done, setDone] = useState<"ok" | "fail" | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cssRules(els));
      setDone("ok");
    } catch {
      setDone("fail");
    }
    window.setTimeout(() => setDone(null), 2000);
  };
  return (
    <fieldset className="bg-kinds">
      <legend>코드</legend>
      <div className="bg-row">
        <button type="button" className="fmt-btn" onClick={() => void copy()}>
          CSS 복사
        </button>
        <span className="bg-muted" role="status">
          {done === "ok" ? "복사했어요" : done === "fail" ? "복사하지 못했어요" : ""}
        </span>
      </div>
    </fieldset>
  );
}

const pane: PaneDef = { id: "format", title: "서식", Component: FormatPane, width: 280 };
export default pane;
