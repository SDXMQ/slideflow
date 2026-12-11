import {
  Blend,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  SunMedium,
} from "lucide-react";
import { useEffect, useState } from "react";
import { applyToSelection } from "../editor/actions.ts";
import { useEditor, useSelectedElements } from "../editor/store.ts";
import type { Effect, Element, Recolor } from "../model.ts";
import {
  MenuHeader,
  MenuItem,
  MenuSeparator,
  RibbonButton,
  RibbonDropdown,
  RibbonGroup,
} from "./components.tsx";
import "./pictureAdjust.css";

/**
 * 그림 서식 탭의 "조정" 그룹: 수정(밝기·대비), 색(채도·다시 칠하기), 투명도, 보정 옵션, 그림 원래대로.
 * 값은 요소 효과 `pictureAdjust` 로 저장되고 코어가 <img> 에 CSS filter 로 그린다.
 */

type Adjust = Extract<Effect, { type: "pictureAdjust" }>;

const isPicture = (e: Element) => e.content.type === "image";

function adjustOf(el: Element | undefined): Adjust {
  const fx = el?.effects.find((f): f is Adjust => f.type === "pictureAdjust");
  return fx ?? { type: "pictureAdjust" };
}

/** 코어 Effect::picture_filter 와 같은 계산 (미리보기 썸네일용) */
export function pictureFilter(a: Adjust): string {
  const c = (v: number | undefined) =>
    Number.isFinite(v) ? Math.max(-1, Math.min(1, v!)) : 0;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const parts: string[] = [];
  const recolor: Record<Recolor, string> = {
    grayscale: "grayscale(1)",
    sepia: "sepia(1)",
    blackWhite: "grayscale(1) contrast(8)",
    washout: "contrast(0.35) brightness(1.55)",
    invert: "invert(1)",
  };
  if (a.recolor) parts.push(recolor[a.recolor]);
  const b = c(a.brightness);
  const k = c(a.contrast);
  const s = c(a.saturation);
  if (b) parts.push(`brightness(${r(1 + b)})`);
  if (k) parts.push(`contrast(${r(1 + k)})`);
  if (s) parts.push(`saturate(${r(s > 0 ? 1 + 2 * s : 1 + s)})`);
  const h = (((a.hue ?? 0) % 360) + 360) % 360;
  if (h) parts.push(`hue-rotate(${r(h)}deg)`);
  return parts.join(" ") || "none";
}

const isNeutral = (a: Adjust) =>
  !a.brightness &&
  !a.contrast &&
  !a.saturation &&
  !((a.hue ?? 0) % 360) &&
  !a.recolor;

/** 고른 그림 모두의 보정을 바꾼다 (Undo 1단계) */
function setAdjust(edit: (a: Adjust) => Adjust) {
  return applyToSelection((el) => {
    if (!isPicture(el)) return null;
    const next = edit({ ...adjustOf(el) });
    const rest = el.effects.filter((f) => f.type !== "pictureAdjust");
    const effects = isNeutral(next) ? rest : [...rest, next];
    return { type: "setEffects", elementId: el.id, effects };
  });
}

/** 캔버스에 그려진 그림 주소 (썸네일에 쓴다) */
function usePictureSrc(id: string | undefined) {
  const html = useEditor((s) =>
    s.currentSlideId ? s.slideHtml[s.currentSlideId] : "",
  );
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return setSrc(null);
    const img = document.querySelector<HTMLImageElement>(
      `.slide-render [data-el-id="${CSS.escape(id)}"] img`,
    );
    setSrc(img?.src ?? null);
  }, [id, html]);
  return src;
}

function Thumb({
  src,
  adjust,
  label,
  active,
  onPick,
}: {
  src: string | null;
  adjust: Adjust;
  label: string;
  active?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className={`pic-thumb${active ? " is-active" : ""}`}
      title={label}
      onClick={onPick}
    >
      {src ? (
        <img src={src} alt="" style={{ filter: pictureFilter(adjust) }} />
      ) : (
        <span
          className="pic-thumb-blank"
          style={{ filter: pictureFilter(adjust) }}
        />
      )}
      <span className="pic-thumb-label">{label}</span>
    </button>
  );
}

const STEPS = [-0.4, -0.2, 0, 0.2, 0.4];
const pct = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`;
const SATURATIONS = [-1, -0.67, -0.33, 0, 0.33, 0.67, 1];
const RECOLORS: [Recolor | null, string][] = [
  [null, "다시 칠하지 않음"],
  ["grayscale", "회색조"],
  ["sepia", "세피아"],
  ["blackWhite", "흑백"],
  ["washout", "희미하게"],
  ["invert", "색 반전"],
];
const OPACITIES = [0, 0.15, 0.3, 0.5, 0.65, 0.8, 0.95];

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="pic-slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(e) => setDraft(Number(e.target.value))}
        // 끌기를 마칠 때만 커밋 (DESIGN §3)
        onPointerUp={() => draft !== value && onChange(draft)}
        onKeyUp={() => draft !== value && onChange(draft)}
      />
      <output>{format(draft)}</output>
    </label>
  );
}

export function PictureAdjustGroup() {
  const sel = useSelectedElements();
  const pics = sel.filter(isPicture);
  const first = pics[0];
  const a = adjustOf(first);
  const src = usePictureSrc(first?.id);
  const opacity = first?.style.opacity ?? 1;

  return (
    <RibbonGroup label="조정">
      <RibbonDropdown
        size="large"
        icon={SunMedium}
        label="수정"
        title="밝기·대비"
      >
        {(close) => (
          <div className="pic-menu">
            <MenuHeader>밝기/대비</MenuHeader>
            <div
              className="pic-grid"
              style={{ gridTemplateColumns: `repeat(${STEPS.length}, auto)` }}
            >
              {STEPS.flatMap((k) =>
                STEPS.map((b) => (
                  <Thumb
                    key={`${b}:${k}`}
                    src={src}
                    adjust={{ ...a, brightness: b, contrast: k }}
                    label={`밝기 ${pct(b)} 대비 ${pct(k)}`}
                    active={
                      (a.brightness ?? 0) === b && (a.contrast ?? 0) === k
                    }
                    onPick={() => {
                      close();
                      void setAdjust((x) => ({
                        ...x,
                        brightness: b,
                        contrast: k,
                      }));
                    }}
                  />
                )),
              )}
            </div>
          </div>
        )}
      </RibbonDropdown>
      <RibbonDropdown
        size="large"
        icon={Palette}
        label="색"
        title="채도·다시 칠하기"
      >
        {(close) => (
          <div className="pic-menu">
            <MenuHeader>채도</MenuHeader>
            <div
              className="pic-grid"
              style={{
                gridTemplateColumns: `repeat(${SATURATIONS.length}, auto)`,
              }}
            >
              {SATURATIONS.map((s) => (
                <Thumb
                  key={s}
                  src={src}
                  adjust={{ ...a, recolor: null, saturation: s }}
                  label={`채도 ${Math.round((s > 0 ? 1 + 2 * s : 1 + s) * 100)}%`}
                  active={(a.saturation ?? 0) === s}
                  onPick={() => {
                    close();
                    void setAdjust((x) => ({ ...x, saturation: s }));
                  }}
                />
              ))}
            </div>
            <MenuHeader>다시 칠하기</MenuHeader>
            <div
              className="pic-grid"
              style={{
                gridTemplateColumns: `repeat(${RECOLORS.length}, auto)`,
              }}
            >
              {RECOLORS.map(([rc, name]) => (
                <Thumb
                  key={name}
                  src={src}
                  adjust={{ ...a, recolor: rc }}
                  label={name}
                  active={(a.recolor ?? null) === rc}
                  onPick={() => {
                    close();
                    void setAdjust((x) => ({ ...x, recolor: rc }));
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </RibbonDropdown>
      <RibbonDropdown size="large" icon={Blend} label="투명도">
        {(close) => (
          <>
            {OPACITIES.map((t) => (
              <MenuItem
                key={t}
                label={`투명도 ${Math.round(t * 100)}%`}
                checked={Math.abs(1 - opacity - t) < 0.01}
                onClick={() => {
                  close();
                  void applyToSelection((el) =>
                    isPicture(el)
                      ? {
                          type: "setStyle",
                          elementId: el.id,
                          style: { ...el.style, opacity: 1 - t },
                        }
                      : null,
                  );
                }}
              />
            ))}
          </>
        )}
      </RibbonDropdown>
      <RibbonDropdown
        size="large"
        icon={SlidersHorizontal}
        label="그림 보정 옵션"
      >
        {() => (
          <div className="pic-options">
            <MenuHeader>그림 보정</MenuHeader>
            <Slider
              label="밝기"
              value={a.brightness ?? 0}
              min={-1}
              max={1}
              step={0.05}
              format={pct}
              onChange={(v) => void setAdjust((x) => ({ ...x, brightness: v }))}
            />
            <Slider
              label="대비"
              value={a.contrast ?? 0}
              min={-1}
              max={1}
              step={0.05}
              format={pct}
              onChange={(v) => void setAdjust((x) => ({ ...x, contrast: v }))}
            />
            <Slider
              label="채도"
              value={a.saturation ?? 0}
              min={-1}
              max={1}
              step={0.05}
              format={pct}
              onChange={(v) => void setAdjust((x) => ({ ...x, saturation: v }))}
            />
            <Slider
              label="색조"
              value={a.hue ?? 0}
              min={0}
              max={359}
              step={1}
              format={(v) => `${Math.round(v)}°`}
              onChange={(v) => void setAdjust((x) => ({ ...x, hue: v }))}
            />
            <MenuSeparator />
            <Slider
              label="투명도"
              value={Math.round((1 - opacity) * 100)}
              min={0}
              max={100}
              step={1}
              format={(v) => `${v}%`}
              onChange={(v) =>
                void applyToSelection((el) =>
                  isPicture(el)
                    ? {
                        type: "setStyle",
                        elementId: el.id,
                        style: { ...el.style, opacity: 1 - v / 100 },
                      }
                    : null,
                )
              }
            />
          </div>
        )}
      </RibbonDropdown>
      <RibbonButton
        size="large"
        icon={RotateCcw}
        label="그림 원래대로"
        title="밝기·대비·색·투명도 보정을 모두 지웁니다"
        disabled={isNeutral(a) && opacity >= 1}
        onClick={() =>
          void applyToSelection((el) => {
            if (!isPicture(el)) return null;
            return {
              type: "batch",
              commands: [
                {
                  type: "setEffects",
                  elementId: el.id,
                  effects: el.effects.filter((f) => f.type !== "pictureAdjust"),
                },
                {
                  type: "setStyle",
                  elementId: el.id,
                  style: { ...el.style, opacity: 1 },
                },
              ],
            };
          })
        }
      />
    </RibbonGroup>
  );
}
