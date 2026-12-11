import { useEffect, useRef, useState } from "react";
import { batch } from "../editor/actions.ts";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import type { Background } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { backgroundCss, GRADIENTS } from "../design/themes.ts";
import type { PaneDef } from "./registry.ts";

/** 색 입력: 선택기를 닫을 때(change)만 커밋해 Undo 가 한 단계로 남게 한다 */
export function ColorField({ value, onCommit }: { value: string; onCommit: (c: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onChange = () => onCommit(el.value);
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, [onCommit]);
  return <input ref={ref} type="color" className="bg-color" value={/^#[0-9a-f]{6}$/i.test(draft) ? draft : "#ffffff"} onChange={(e) => setDraft(e.target.value)} />;
}

type FillKind = "theme" | "solid" | "linearGradient" | "image";

/** 배경 서식 창: 현재 슬라이드 배경 (단색 / 그라디언트 / 그림), 모두 적용, 원래대로 */
function BackgroundPane() {
  const slide = useCurrentSlide();
  const doc = useEditor((s) => s.doc);
  if (!slide || !doc) return null;
  const bg = slide.background;
  const effective = bg ?? doc.theme.background;
  const kind: FillKind = bg ? bg.type : "theme";
  const images = doc.assets.filter((a) => a.kind === "image");

  const set = (background: Background | null) => editor().apply({ type: "setSlideBackground", slideId: slide.id, background });
  const pickKind = (k: FillKind) => {
    if (k === "theme") return set(null);
    if (k === "solid") return set({ type: "solid", color: effective.type === "solid" ? effective.color : "#ffffff" });
    if (k === "linearGradient") return set(effective.type === "linearGradient" ? effective : GRADIENTS[0]);
    if (images[0]) set({ type: "image", assetId: images[0].id });
  };
  const applyAll = () =>
    editor().apply(batch(doc.slides.map((s) => ({ type: "setSlideBackground", slideId: s.id, background: slide.background ?? null }))));

  return (
    <div className="bg-pane">
      <div className="bg-preview" style={{ background: backgroundCss(effective) }}>
        {kind === "theme" ? "테마 배경" : ""}
      </div>
      <fieldset className="bg-kinds">
        <legend>채우기</legend>
        {(
          [
            ["theme", "테마 배경 사용"],
            ["solid", "단색 채우기"],
            ["linearGradient", "그라데이션 채우기"],
            ["image", "그림 채우기"],
          ] as [FillKind, string][]
        ).map(([k, label]) => (
          <label key={k} className={k === "image" && !images.length ? "is-disabled" : ""}>
            <input type="radio" name="bg-kind" checked={kind === k} disabled={k === "image" && !images.length} onChange={() => pickKind(k)} />
            {label}
          </label>
        ))}
      </fieldset>

      {bg?.type === "solid" && (
        <div className="bg-row">
          <span>색</span>
          <ColorField value={bg.color} onCommit={(color) => set({ type: "solid", color })} />
          <div className="bg-swatches">
            {doc.theme.colors.map((c, i) => (
              <button key={i} type="button" className="swatch" style={{ background: c }} title={c} onClick={() => set({ type: "solid", color: c })} />
            ))}
          </div>
        </div>
      )}

      {bg?.type === "linearGradient" && (
        <>
          <div className="bg-grads">
            {GRADIENTS.map((g, i) => (
              <button key={i} type="button" className="bg-grad" style={{ background: backgroundCss(g) }} onClick={() => set(g)} title="그라데이션 프리셋" />
            ))}
          </div>
          <div className="bg-row">
            <span>종류</span>
            <select value={bg.shape ?? "linear"} onChange={(e) => set(e.target.value === "radial" ? { ...bg, shape: "radial" } : { type: "linearGradient", angle: bg.angle, stops: bg.stops })}>
              <option value="linear">선형</option>
              <option value="radial">방사형</option>
            </select>
          </div>
          {bg.shape !== "radial" && <RibbonNumber label="각도" value={bg.angle} min={0} max={360} suffix="°" onCommit={(angle) => set({ ...bg, angle })} />}
          {bg.stops.map((st, i) => (
            <div key={i} className="bg-row">
              <span>중지점 {i + 1}</span>
              <ColorField
                value={st.color}
                onCommit={(color) => set({ ...bg, stops: bg.stops.map((s, j) => (j === i ? { ...s, color } : s)) })}
              />
              <span className="bg-muted">{Math.round(st.offset * 100)}%</span>
            </div>
          ))}
        </>
      )}

      {kind === "image" && bg?.type === "image" && (
        <div className="bg-row">
          <span>그림</span>
          <select value={bg.assetId} onChange={(e) => set({ type: "image", assetId: e.target.value })}>
            {images.map((a) => (
              <option key={a.id} value={a.id}>
                {a.path.split("/").pop() ?? a.id}
              </option>
            ))}
          </select>
        </div>
      )}
      {!images.length && <p className="bg-muted">그림 채우기: 삽입 탭에서 그림을 추가하면 여기서 고를 수 있습니다.</p>}

      <div className="bg-actions">
        <button type="button" onClick={() => set(null)} disabled={!bg}>
          배경 원래대로
        </button>
        <button type="button" onClick={applyAll}>
          모두 적용
        </button>
      </div>
    </div>
  );
}

const pane: PaneDef = { id: "background", title: "배경 서식", width: 280, Component: BackgroundPane };
export default pane;
