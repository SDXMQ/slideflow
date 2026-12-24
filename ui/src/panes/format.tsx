import { useMemo, useState, type ReactNode } from "react";
import { frameOf, framesCommand } from "../editor/breakpoint.ts";
import { Baseline, PaintBucket, Scaling, Sparkles, SquareDashed, TextCursorInput } from "lucide-react";
import { boundsOf } from "../canvas/geometry.ts";
import { applyToSelection, groupSelection, selectionHasGroup, ungroupSelection, updateSelectedRuns, updateSelectedText } from "../editor/actions.ts";
import { pickImageAsset } from "../editor/insert.ts";
import { useIsFrontend } from "../editor/mode.ts";
import { editor, useEditor, useSelectedElements } from "../editor/store.ts";
import type { Anchor, AnchorX, AnchorY, Border, Color, Command, Effect, Element, Frame, GradientStop, ImageFit, Shadow, Style } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ColorField } from "./background.tsx";
import { cssRules, joinColor, splitColor } from "./css.ts";
import { CSS_SHAPES } from "../shapes/catalog.ts";
import { ShapeSection } from "../shapes/ShapeSection.tsx";
import { TextBoxSection } from "./TextBoxSection.tsx";
import { ImageAltEditor, type ImageElement } from "./altText.tsx";
import type { PaneDef } from "./registry.ts";

/*
 * 서식 창: [도형 옵션 | 텍스트 옵션] 탭 → 아이콘 그룹 → 접히는 섹션.
 *  도형 옵션: 채우기 및 선 / 효과 / 크기 및 속성
 *  텍스트 옵션: 텍스트 채우기 및 윤곽선 / 텍스트 효과 / 텍스트 상자
 * 모든 값은 HTML/CSS 로 그대로 내보낼 수 있는 것만 쓴다 (내보내기: core export/html.rs).
 * 값은 입력을 마칠 때(Enter·포커스 이동) 커밋 1회 = Undo 1단계. 여러 개를 고르면 모두에 적용.
 */

const round = (v: number) => Math.round(v * 10) / 10;
const pct = (alpha: number) => Math.round((1 - alpha) * 100);

/** 사각형·타원 말고 SVG 로 그리는 도형 (모서리 반경 대신 조절값을 쓴다) */
const svgShape = (el: Element) => (el.content.type === "shape" && !CSS_SHAPES.has(el.content.shape)) || el.content.type === "path";

/** 선택 요소들의 frame 을 한 번에 커밋 */
function setFrames(els: Element[], fn: (f: Frame) => Frame) {
  return editor().apply(framesCommand(els.map((e) => [e.id, fn(frameOf(e))])));
}

function setStyles(fn: (s: Style) => Style) {
  return applyToSelection((el) => ({ type: "setStyle", elementId: el.id, style: fn(el.style) }) as Command);
}

/** 효과 목록에서 type 이 같은 효과 하나를 바꾸거나(null 이면 뺀다) 더한다 */
function setEffect<T extends Effect["type"]>(type: T, next: ((cur: Extract<Effect, { type: T }> | undefined) => Extract<Effect, { type: T }> | null), only?: (el: Element) => boolean) {
  return applyToSelection((el) => {
    if (only && !only(el)) return null;
    const cur = el.effects.find((f) => f.type === type) as Extract<Effect, { type: T }> | undefined;
    const value = next(cur);
    const rest = el.effects.filter((f) => f.type !== type);
    return { type: "setEffects", elementId: el.id, effects: value ? [...rest, value] : rest } as Command;
  });
}

const findEffect = <T extends Effect["type"]>(el: Element | undefined, type: T) =>
  el?.effects.find((f) => f.type === type) as Extract<Effect, { type: T }> | undefined;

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

/** 프레젠테이션 모드에서도 쓰는 효과 (네온·텍스트 효과·반사·이동 경로·모핑 짝·3D 회전·3D 서식·유리) */
const PRESENTATION_EFFECTS: Effect["type"][] = ["neon", "gradientText", "textOutline", "textShadow", "reflection", "motionPath", "morphKey", "tilt", "extrude", "glass"];

/**
 * 프레젠테이션 모드에서는 보이지 않는 프론트엔드 전용 설정이 이 개체에 들어 있는지 (있으면 서식 창에 안내를 띄운다).
 * 모드는 보이는 것만 바꾸므로, 숨은 설정 때문에 개체가 예상과 다르게 보일 때 이유를 알려 준다.
 */
export function frontendSettingsOf(el: Element): string[] {
  const out: string[] = [];
  if (el.anchor) out.push("화면비 위치 기준");
  if (el.style.backdropBlur > 0) out.push("배경 흐림");
  if (el.effects.some((f) => !PRESENTATION_EFFECTS.includes(f.type))) out.push("웹 효과");
  // 슬라이드 이동·링크 동작은 삽입 탭 "동작"(실행 설정)이라 두 모드 모두에 있다
  const NAV = ["nextSlide", "prevSlide", "goToSlide", "openLink"];
  if (el.interactions?.some((i) => !NAV.includes(i.action.type)) || el.startHidden) out.push("인터랙션");
  if (el.web && (el.web.htmlId || el.web.classes?.length || el.web.css)) out.push("요소 속성 (id·클래스·CSS)");
  return out;
}

type Tab = "shape" | "text";
type Group = "fill" | "effects" | "size" | "textFill" | "textEffects" | "textBox";

/** 창을 다시 열어도 마지막에 보던 탭·그룹을 기억한다 */
let lastTab: Tab = "shape";
let lastGroup: Record<Tab, Group> = { shape: "fill", text: "textFill" };

function FormatPane() {
  const els = useSelectedElements();
  const frontend = useIsFrontend();
  const hasText = els.some((e) => e.content.type === "text");
  const [tab, setTabState] = useState<Tab>(lastTab);
  const [groups, setGroups] = useState(lastGroup);
  if (!els.length) return <div className="bg-pane bg-muted">개체를 선택하면 서식을 바꿀 수 있습니다.</div>;

  const curTab: Tab = tab === "text" && !hasText ? "shape" : tab;
  const group = groups[curTab];
  const setTab = (t: Tab) => {
    lastTab = t;
    setTabState(t);
  };
  const setGroup = (g: Group) => {
    const next = { ...groups, [curTab]: g };
    lastGroup = next;
    setGroups(next);
  };
  const hidden = frontend ? [] : [...new Set(els.flatMap(frontendSettingsOf))];

  const iconBtn = (g: Group, icon: typeof PaintBucket, label: string) => {
    const Icon = icon;
    return (
      <button key={g} type="button" className={`fmt-icon${group === g ? " active" : ""}`} title={label} aria-label={label} aria-pressed={group === g} onClick={() => setGroup(g)}>
        <Icon size={18} strokeWidth={1.75} />
      </button>
    );
  };

  return (
    <div className="bg-pane fmt-pane">
      {hidden.length > 0 && (
        <div className="fmt-hidden-note" role="note">
          <span>프론트엔드 모드 설정이 적용되어 있어요: {hidden.join(", ")}</span>
          <button type="button" className="fmt-btn" onClick={() => editor().setMode("frontend")}>
            프론트엔드 모드로 보기
          </button>
        </div>
      )}
      <div className="fmt-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={curTab === "shape"} className={`fmt-tab${curTab === "shape" ? " active" : ""}`} onClick={() => setTab("shape")}>
          도형 옵션
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={curTab === "text"}
          disabled={!hasText}
          title={hasText ? undefined : "텍스트 상자를 선택하면 쓸 수 있어요"}
          className={`fmt-tab${curTab === "text" ? " active" : ""}`}
          onClick={() => setTab("text")}
        >
          텍스트 옵션
        </button>
      </div>
      <div className="fmt-icons">
        {curTab === "shape"
          ? [iconBtn("fill", PaintBucket, "채우기 및 선"), iconBtn("effects", Sparkles, "효과"), iconBtn("size", Scaling, "크기 및 속성")]
          : [iconBtn("textFill", Baseline, "텍스트 채우기 및 윤곽선"), iconBtn("textEffects", SquareDashed, "텍스트 효과"), iconBtn("textBox", TextCursorInput, "텍스트 상자")]}
      </div>
      {group === "fill" && <FillAndLine els={els} />}
      {group === "effects" && <ShapeEffects els={els} frontend={frontend} />}
      {group === "size" && <SizeAndProps els={els} frontend={frontend} />}
      {group === "textFill" && <TextFillAndOutline els={els} />}
      {group === "textEffects" && <TextEffects els={els} />}
      {group === "textBox" && <TextBox els={els} />}
    </div>
  );
}

/** 접히는 섹션 (서식 창의 ▸ 채우기 등) */
function Section({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="fmt-section" open={defaultOpen}>
      <summary>{title}</summary>
      <div className="fmt-section-body">{children}</div>
    </details>
  );
}

/** 라디오 한 줄 */
function Radio({ name, checked, label, onChange, disabled }: { name: string; checked: boolean; label: string; onChange: () => void; disabled?: boolean }) {
  return (
    <label className={disabled ? "is-disabled" : undefined}>
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} />
      {label}
    </label>
  );
}

/** 색 + 투명도(%) 한 줄. 투명도는 rgba 의 알파로 저장한다 */
function ColorAlpha({ value, onCommit, label = "색" }: { value: Color; onCommit: (c: Color) => void; label?: string }) {
  const { hex, alpha } = splitColor(value);
  return (
    <div className="bg-row">
      <span>{label}</span>
      <ColorField value={hex} onCommit={(c) => onCommit(joinColor(c, alpha))} />
      <RibbonNumber label="투명도" value={pct(alpha)} min={0} max={100} suffix="%" onCommit={(t) => onCommit(joinColor(hex, 1 - t / 100))} />
    </div>
  );
}

function ThemeSwatches({ onPick }: { onPick: (c: string) => void }) {
  const theme = useEditor((s) => s.doc?.theme.colors);
  return (
    <div className="bg-swatches">
      {theme?.map((c, i) => <button key={i} type="button" className="swatch" style={{ background: c }} title={c} onClick={() => onPick(c)} />)}
    </div>
  );
}

/* ---------------- 도형 옵션 › 채우기 및 선 ---------------- */

function FillAndLine({ els }: { els: Element[] }) {
  const theme = useEditor((s) => s.doc?.theme.colors);
  // 셀렉터는 같은 참조를 돌려줘야 한다 (매번 새 배열이면 다시 그리기가 끝없이 돈다)
  const assets = useEditor((s) => s.doc?.assets);
  const images = useMemo(() => assets?.filter((a) => a.kind === "image") ?? [], [assets]);
  const first = els[0].style;
  const fill = first.fill;
  const solid = fill.type === "solid" ? fill.color : null;
  const base = solid ?? (fill.type === "linearGradient" ? fill.stops[0]?.color : null) ?? theme?.[1] ?? "#2563eb";
  const canImage = els.every(
    (e) => e.content.type === "text" || (e.content.type === "shape" && e.content.shape !== "line") || (e.content.type === "path" && e.content.subpaths.some((s) => s.closed)),
  );
  const border = first.border;
  const setBorder = (b: Border | undefined) => setStyles((s) => ({ ...s, border: b }));

  const pickImage = async (assetId?: string) => {
    const id = assetId ?? (await pickImageAsset())?.id;
    if (!id) return;
    const fit: ImageFit = fill.type === "image" ? (fill.fit ?? "cover") : "cover";
    await setStyles((s) => ({ ...s, fill: { type: "image", assetId: id, fit } }));
  };

  return (
    <>
      <Section title="채우기">
        <Radio name="fmt-fill" label="채우기 없음" checked={fill.type === "none"} onChange={() => setStyles((s) => ({ ...s, fill: { type: "none" } }))} />
        <Radio name="fmt-fill" label="단색 채우기" checked={fill.type === "solid"} onChange={() => setStyles((s) => ({ ...s, fill: { type: "solid", color: base } }))} />
        <Radio
          name="fmt-fill"
          label="그라데이션 채우기"
          checked={fill.type === "linearGradient"}
          onChange={() =>
            setStyles((s) => ({
              ...s,
              fill: {
                type: "linearGradient",
                angle: 135,
                stops: [
                  { color: splitColor(base).hex, offset: 0 },
                  { color: theme?.[2] ?? "#7c3aed", offset: 1 },
                ],
              },
            }))
          }
        />
        <Radio
          name="fmt-fill"
          label="그림 채우기"
          disabled={!canImage}
          checked={fill.type === "image"}
          onChange={() => void pickImage(images[images.length - 1]?.id)}
        />
        {solid && (
          <>
            <ColorAlpha value={solid} onCommit={(color) => setStyles((s) => ({ ...s, fill: { type: "solid", color } }))} />
            <ThemeSwatches onPick={(c) => setStyles((s) => ({ ...s, fill: { type: "solid", color: joinColor(c, splitColor(solid).alpha) } }))} />
          </>
        )}
        {fill.type === "linearGradient" && (
          <>
            <label className="fmt-inline">
              <span>종류</span>
              <select
                value={fill.shape ?? "linear"}
                onChange={(e) => {
                  const shape = e.target.value === "radial" ? ("radial" as const) : undefined;
                  setStyles((s) => (s.fill.type === "linearGradient" ? { ...s, fill: { type: "linearGradient", angle: s.fill.angle, stops: s.fill.stops, ...(shape ? { shape } : {}) } } : s));
                }}
              >
                <option value="linear">선형</option>
                <option value="radial">방사형</option>
              </select>
            </label>
            <GradientEditor angle={fill.angle} stops={fill.stops} radial={fill.shape === "radial"} />
          </>
        )}
        {fill.type === "image" && (
          <>
            <div className="bg-row">
              <span>그림</span>
              <select value={fill.assetId} onChange={(e) => void pickImage(e.target.value)}>
                {images.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.path.split("/").pop()}
                  </option>
                ))}
              </select>
              <button type="button" className="fmt-btn" onClick={() => void pickImage()}>
                파일에서…
              </button>
            </div>
            <div className="bg-row">
              <span>맞춤</span>
              <select
                value={fill.fit ?? "cover"}
                onChange={(e) => setStyles((s) => (s.fill.type === "image" ? { ...s, fill: { ...s.fill, fit: e.target.value as ImageFit } } : s))}
              >
                <option value="cover">잘라서 채우기</option>
                <option value="contain">전체 보이기</option>
                <option value="stretch">늘이기</option>
              </select>
            </div>
          </>
        )}
        {!canImage && <span className="bg-muted">그림 채우기는 도형과 텍스트 상자에 쓸 수 있어요.</span>}
        <RibbonNumber
          label="전체 투명도"
          value={Math.round((1 - first.opacity) * 100)}
          min={0}
          max={100}
          suffix="%"
          onCommit={(t) => setStyles((s) => ({ ...s, opacity: 1 - t / 100 }))}
        />
      </Section>

      <Section title="선">
        <Radio name="fmt-line" label="선 없음" checked={!border} onChange={() => setBorder(undefined)} />
        <Radio name="fmt-line" label="실선" checked={!!border} onChange={() => setBorder(border ?? { width: 2, color: "#111827", style: "solid" })} />
        {border && (
          <>
            <ColorAlpha value={border.color} onCommit={(color) => setBorder({ ...border, color })} />
            <div className="fmt-grid">
              <RibbonNumber label="너비" value={border.width} min={0} max={200} suffix="px" onCommit={(width) => setBorder({ ...border, width })} />
              <label className="fmt-inline">
                <span>대시</span>
                <select value={border.style} onChange={(e) => setBorder({ ...border, style: e.target.value as Border["style"] })}>
                  <option value="solid">실선</option>
                  <option value="dashed">파선</option>
                  <option value="dotted">점선</option>
                </select>
              </label>
            </div>
          </>
        )}
        {!els.every(svgShape) && (
          <RibbonNumber label="모서리 둥글기" value={first.radius} min={0} max={2000} suffix="px" onCommit={(radius) => setStyles((s) => ({ ...s, radius }))} />
        )}
      </Section>
    </>
  );
}

/** 그라데이션: 각도와 처음·끝 색 (가운데 색이 있으면 그대로 둔다) */
function GradientEditor({ angle, stops, onChange, radial }: { angle: number; stops: GradientStop[]; onChange?: (angle: number, stops: GradientStop[]) => void; radial?: boolean }) {
  const firstStop = stops[0] ?? { color: "#ffffff", offset: 0 };
  const lastStop = stops[stops.length - 1] ?? { color: "#000000", offset: 1 };
  const set = (next: { angle?: number; from?: string; to?: string }) => {
    const list = stops.length >= 2 ? [...stops] : [firstStop, lastStop];
    if (next.from) list[0] = { ...list[0], color: next.from };
    if (next.to) list[list.length - 1] = { ...list[list.length - 1], color: next.to };
    const a = next.angle ?? angle;
    if (onChange) return onChange(a, list);
    return setStyles((s) => (s.fill.type === "linearGradient" ? { ...s, fill: { ...s.fill, angle: a, stops: list } } : s));
  };
  return (
    <>
      <div className="bg-row">
        <span>시작</span>
        <ColorField value={splitColor(firstStop.color).hex} onCommit={(from) => set({ from })} />
        <span>끝</span>
        <ColorField value={splitColor(lastStop.color).hex} onCommit={(to) => set({ to })} />
      </div>
      {!radial && <RibbonNumber label="각도" value={angle} min={-360} max={360} suffix="°" onCommit={(a) => set({ angle: a })} />}
    </>
  );
}

/* ---------------- 도형 옵션 › 효과 ---------------- */

/** 그림자 미리 설정 (바깥쪽 그림자 프리셋) */
const SHADOW_PRESETS: { name: string; shadow: Shadow | undefined }[] = [
  { name: "그림자 없음", shadow: undefined },
  { name: "아래", shadow: { x: 0, y: 4, blur: 8, spread: 0, color: "rgba(0, 0, 0, 0.3)" } },
  { name: "오른쪽 아래", shadow: { x: 4, y: 4, blur: 6, spread: 0, color: "rgba(0, 0, 0, 0.35)" } },
  { name: "가운데 (사방)", shadow: { x: 0, y: 0, blur: 12, spread: 2, color: "rgba(0, 0, 0, 0.3)" } },
  { name: "부드럽고 크게", shadow: { x: 0, y: 12, blur: 32, spread: 0, color: "rgba(0, 0, 0, 0.25)" } },
];

/** x·y ↔ 간격·각도 (0° = 오른쪽, 90° = 아래) */
const toPolar = (x: number, y: number) => ({ distance: round(Math.hypot(x, y)), angle: Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360) });
const fromPolar = (distance: number, angle: number) => ({
  x: round(distance * Math.cos((angle * Math.PI) / 180)),
  y: round(distance * Math.sin((angle * Math.PI) / 180)),
});

function ShapeEffects({ els, frontend }: { els: Element[]; frontend: boolean }) {
  const first = els[0].style;
  const shadow = first.shadow;
  const setShadow = (next: Partial<Shadow>) => setStyles((s) => (s.shadow ? { ...s, shadow: { ...s.shadow, ...next } } : s));
  const neon = findEffect(els[0], "neon");
  return (
    <>
      <Section title="그림자">
        <div className="bg-row">
          <span>미리 설정</span>
          <select
            value={SHADOW_PRESETS.findIndex((p) => JSON.stringify(p.shadow) === JSON.stringify(shadow))}
            onChange={(e) => {
              const p = SHADOW_PRESETS[Number(e.target.value)];
              if (p) setStyles((s) => ({ ...s, shadow: p.shadow }));
            }}
          >
            <option value={-1} disabled>
              사용자 지정
            </option>
            {SHADOW_PRESETS.map((p, i) => (
              <option key={p.name} value={i}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {shadow && <ShadowFields x={shadow.x} y={shadow.y} blur={shadow.blur} color={shadow.color} spread={shadow.spread} onChange={setShadow} />}
      </Section>

      <Section title="네온 (빛 번짐)">
        <NeonFields neon={neon} />
      </Section>

      <Section title="반사">
        <ReflectionFields reflection={findEffect(els[0], "reflection")} />
      </Section>

      <Section title="유리 (글래스)">
        <GlassFields glass={findEffect(els[0], "glass")} />
      </Section>

      <Section title="부드러운 가장자리">
        <RibbonNumber label="흐리게" value={first.blur} min={0} max={200} suffix="px" onCommit={(blur) => setStyles((s) => ({ ...s, blur }))} />
        <span className="bg-muted">개체 전체를 흐리게 합니다 (CSS blur).</span>
      </Section>

      {frontend && (
        <Section title="뒤 배경 흐림">
          <RibbonNumber label="흐리게" value={first.backdropBlur} min={0} max={200} suffix="px" onCommit={(backdropBlur) => setStyles((s) => ({ ...s, backdropBlur }))} />
          <span className="bg-muted">채우기가 반투명할 때 유리처럼 보입니다 (CSS backdrop-filter).</span>
        </Section>
      )}
    </>
  );
}

const GLASS_DEFAULT: Omit<Extract<Effect, { type: "glass" }>, "type"> = { tint: "rgba(255,255,255,0.16)", blur: 24 };

/** 유리 효과: 뒤 배경을 흐리게 비치는 반투명 카드 (런타임 .sf-fx-glass, 블러를 못 쓰는 환경은 진한 바탕색으로 대체) */
function GlassFields({ glass }: { glass: Extract<Effect, { type: "glass" }> | undefined }) {
  return (
    <>
      <Radio name="fmt-glass" label="유리 없음" checked={!glass} onChange={() => setEffect("glass", () => null)} />
      <Radio name="fmt-glass" label="유리 효과" checked={!!glass} onChange={() => setEffect("glass", (cur) => cur ?? { type: "glass", ...GLASS_DEFAULT })} />
      {glass && (
        <>
          <ColorAlpha label="바탕색" value={glass.tint} onCommit={(tint) => setEffect("glass", (cur) => (cur ? { ...cur, tint } : null))} />
          <RibbonNumber label="흐리게" value={glass.blur} min={0} max={100} suffix="px" onCommit={(blur) => setEffect("glass", (cur) => (cur ? { ...cur, blur } : null))} />
          <span className="bg-muted">도형 뒤의 배경이 흐리게 비칩니다. 채우기는 "채우기 없음"으로 두세요.</span>
        </>
      )}
    </>
  );
}

/** 그림자 세부 (도형·텍스트 공용): 색·투명도·크기·흐리게·각도·간격 */
function ShadowFields(p: { x: number; y: number; blur: number; color: Color; spread?: number; onChange: (next: { x?: number; y?: number; blur?: number; color?: Color; spread?: number }) => void }) {
  const { distance, angle } = toPolar(p.x, p.y);
  return (
    <>
      <ColorAlpha value={p.color} onCommit={(color) => p.onChange({ color })} />
      <div className="fmt-grid">
        {p.spread !== undefined && <RibbonNumber label="크기" value={p.spread} min={-200} max={200} suffix="px" onCommit={(spread) => p.onChange({ spread })} />}
        <RibbonNumber label="흐리게" value={p.blur} min={0} max={500} suffix="px" onCommit={(blur) => p.onChange({ blur })} />
        <RibbonNumber label="각도" value={angle} min={0} max={359} suffix="°" onCommit={(a) => p.onChange(fromPolar(distance, a))} />
        <RibbonNumber label="간격" value={distance} min={0} max={500} suffix="px" onCommit={(d) => p.onChange(fromPolar(d, angle))} />
      </div>
    </>
  );
}

/** 네온: 미리 설정(테마 색) + 색·투명도·크기 */
/** 반사 미리 설정 (근접 반사·절반 반사·전체 반사) */
const REFLECTION_PRESETS: { name: string; value: Omit<Extract<Effect, { type: "reflection" }>, "type"> | null }[] = [
  { name: "반사 없음", value: null },
  { name: "근접 반사", value: { opacity: 0.5, size: 0.35, gap: 0 } },
  { name: "절반 반사", value: { opacity: 0.4, size: 0.55, gap: 4 } },
  { name: "전체 반사", value: { opacity: 0.35, size: 1, gap: 8 } },
];

function ReflectionFields({ reflection }: { reflection: Extract<Effect, { type: "reflection" }> | undefined }) {
  const set = (next: Partial<Omit<Extract<Effect, { type: "reflection" }>, "type">>) =>
    setEffect("reflection", (cur) => (cur ? { ...cur, ...next } : null));
  const pct = (v: number) => Math.round(v * 100);
  return (
    <>
      <div className="bg-row">
        <span>미리 설정</span>
        <select
          value={REFLECTION_PRESETS.findIndex((p) =>
            p.value === null ? !reflection : !!reflection && p.value.opacity === reflection.opacity && p.value.size === reflection.size && p.value.gap === (reflection.gap ?? 0),
          )}
          onChange={(e) => {
            const p = REFLECTION_PRESETS[Number(e.target.value)];
            if (p) setEffect("reflection", () => (p.value ? { type: "reflection", ...p.value } : null));
          }}
        >
          <option value={-1} disabled>
            사용자 지정
          </option>
          {REFLECTION_PRESETS.map((p, i) => (
            <option key={p.name} value={i}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {reflection && (
        <div className="fmt-grid">
          <RibbonNumber label="투명도" value={100 - pct(reflection.opacity)} min={0} max={100} suffix="%" onCommit={(t) => set({ opacity: 1 - t / 100 })} />
          <RibbonNumber label="크기" value={pct(reflection.size)} min={5} max={100} suffix="%" onCommit={(v) => set({ size: v / 100 })} />
          <RibbonNumber label="간격" value={reflection.gap ?? 0} min={0} max={200} suffix="px" onCommit={(gap) => set({ gap })} />
        </div>
      )}
      <span className="bg-muted">개체 아래에 비친 모습을 그립니다. Firefox에서는 보이지 않아요.</span>
    </>
  );
}

function NeonFields({ neon }: { neon: Extract<Effect, { type: "neon" }> | undefined }) {
  const theme = useEditor((s) => s.doc?.theme.colors) ?? [];
  return (
    <>
      <div className="bg-row">
        <span>미리 설정</span>
        <button type="button" className={`swatch swatch-none${neon ? "" : " is-on"}`} title="네온 없음" onClick={() => setEffect("neon", () => null)}>
          ✕
        </button>
        {theme.slice(0, 6).map((c, i) => (
          <button key={i} type="button" className="swatch" style={{ background: c, boxShadow: `0 0 6px ${c}` }} title={c} onClick={() => setEffect("neon", (cur) => ({ type: "neon", color: joinColor(c, 0.8), size: cur?.size ?? 12 }))} />
        ))}
      </div>
      {neon && (
        <>
          <ColorAlpha value={neon.color} onCommit={(color) => setEffect("neon", (cur) => (cur ? { ...cur, color } : null))} />
          <RibbonNumber label="크기" value={neon.size} min={1} max={200} suffix="px" onCommit={(size) => setEffect("neon", (cur) => (cur ? { ...cur, size } : null))} />
        </>
      )}
    </>
  );
}

/* ---------------- 도형 옵션 › 크기 및 속성 ---------------- */

function SizeAndProps({ els, frontend }: { els: Element[]; frontend: boolean }) {
  const fit = useEditor((s) => s.doc?.show?.fit ?? "letterbox");
  const multi = els.length > 1;
  const box = multi ? { ...boundsOf(els.map((e) => frameOf(e))), rotation: 0 } : frameOf(els[0]);
  const anchor = els[0].anchor ?? { x: "center", y: "middle" };
  const locked = els.every((e) => e.lockAspect);
  /** 잠긴 개체가 하나라도 있으면 위치·크기를 바꾸지 않는다 */
  const objLocked = els.some((e) => e.locked);
  /** 현재 크기를 기준으로 p% 로 늘리거나 줄인다 (비율 고정이면 두 방향 함께) */
  const scaleBy = (axis: "w" | "h", p: number) => {
    const k = p / 100;
    if (locked) return setBox({ w: box.w * k, h: box.h * k });
    return setBox(axis === "w" ? { w: box.w * k } : { h: box.h * k });
  };

  /** 묶음 상자를 next 로 옮기고 늘린다 (요소 하나면 frame 그대로) */
  const setBox = (next: Partial<Frame>) => {
    if (!multi) return setFrames(els, (f) => ({ ...f, ...next }));
    const nb = { ...box, ...next };
    const sx = nb.w / Math.max(box.w, 1e-6);
    const sy = nb.h / Math.max(box.h, 1e-6);
    return setFrames(els, (f) => ({ ...f, x: nb.x + (f.x - box.x) * sx, y: nb.y + (f.y - box.y) * sy, w: f.w * sx, h: f.h * sy }));
  };
  /** 비율 고정이면 한쪽을 바꿀 때 다른 쪽도 같은 비율로 */
  const setW = (w: number) => setBox(locked && box.w > 0 ? { w, h: (box.h * w) / box.w } : { w });
  const setH = (h: number) => setBox(locked && box.h > 0 ? { h, w: (box.w * h) / box.h } : { h });

  return (
    <>
      <ShapeSection els={els} />
      <Section title={multi ? `크기 (${els.length}개 묶음)` : "크기"}>
        <div className="fmt-grid">
          <RibbonNumber label="높이" value={round(box.h)} min={1} onCommit={setH} disabled={objLocked} />
          <RibbonNumber label="너비" value={round(box.w)} min={1} onCommit={setW} disabled={objLocked} />
        </div>
        {!multi && (
          <RibbonNumber label="회전" value={round(box.rotation)} min={-360} max={360} suffix="°" onCommit={(rotation) => setBox({ rotation })} disabled={objLocked} />
        )}
        <span className="bg-muted">크기 조절 (지금 크기 기준)</span>
        <div className="fmt-grid" key={`${round(box.w)}x${round(box.h)}`}>
          <RibbonNumber label="높이 %" value={100} min={1} max={1000} suffix="%" onCommit={(p) => scaleBy("h", p)} disabled={objLocked} />
          <RibbonNumber label="너비 %" value={100} min={1} max={1000} suffix="%" onCommit={(p) => scaleBy("w", p)} disabled={objLocked} />
        </div>
        <label>
          <input
            type="checkbox"
            checked={locked}
            onChange={(e) => applyToSelection((el) => ({ type: "setLockAspect", elementId: el.id, lock: e.target.checked }) as Command)}
          />
          가로 세로 비율 고정
        </label>
        <label title="잠긴 개체는 끌기·방향키·크기 조절로 바뀌지 않습니다">
          <input
            type="checkbox"
            checked={els.every((e) => e.locked)}
            onChange={(e) => applyToSelection((el) => ({ type: "setLocked", elementId: el.id, locked: e.target.checked }) as Command)}
          />
          개체 잠금 (이동·크기 조절 막기)
        </label>
      </Section>

      <Section title="위치">
        <div className="fmt-grid">
          <RibbonNumber label="가로" value={round(box.x)} onCommit={(x) => setBox({ x })} disabled={objLocked} />
          <RibbonNumber label="세로" value={round(box.y)} onCommit={(y) => setBox({ y })} disabled={objLocked} />
        </div>
        <span className="bg-muted">기준: 슬라이드 왼쪽 위 (px)</span>
        <div className="bg-row">
          <button type="button" className="fmt-btn" disabled={!multi} onClick={() => groupSelection()}>
            그룹
          </button>
          <button type="button" className="fmt-btn" disabled={!selectionHasGroup()} onClick={() => ungroupSelection()}>
            그룹 해제
          </button>
        </div>
      </Section>

      {els.length === 1 && els[0].content.type === "image" && (
        <Section title="대체 텍스트" defaultOpen={false}>
          <ImageAltEditor el={els[0] as ImageElement} />
        </Section>
      )}

      {frontend && (
        <Section title="화면비가 다를 때 위치" defaultOpen={false}>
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
        </Section>
      )}

      {frontend && <CopyCss els={els} />}
    </>
  );
}

/* ---------------- 텍스트 옵션 ---------------- */

const isText = (el: Element) => el.content.type === "text";

function firstRunColor(els: Element[]): Color {
  for (const el of els) {
    if (el.content.type !== "text") continue;
    for (const p of el.content.paragraphs) for (const r of p.runs) if (r.color) return r.color;
  }
  return "#111827";
}

function TextFillAndOutline({ els }: { els: Element[] }) {
  const texts = els.filter(isText);
  const grad = findEffect(texts[0], "gradientText");
  const outline = findEffect(texts[0], "textOutline");
  const color = firstRunColor(texts);
  const theme = useEditor((s) => s.doc?.theme.colors);
  return (
    <>
      <Section title="텍스트 채우기">
        <Radio name="fmt-tfill" label="단색 채우기" checked={!grad} onChange={() => setEffect("gradientText", () => null, isText)} />
        <Radio
          name="fmt-tfill"
          label="그라데이션 채우기"
          checked={!!grad}
          onChange={() =>
            setEffect(
              "gradientText",
              () => ({
                type: "gradientText",
                angle: 90,
                stops: [
                  { color: splitColor(color).hex, offset: 0 },
                  { color: theme?.[2] ?? "#7c3aed", offset: 1 },
                ],
              }),
              isText,
            )
          }
        />
        {grad ? (
          <GradientEditor angle={grad.angle} stops={grad.stops} onChange={(angle, stops) => void setEffect("gradientText", () => ({ type: "gradientText", angle, stops }), isText)} />
        ) : (
          <>
            <ColorAlpha value={color} onCommit={(c) => void updateSelectedRuns((r) => void (r.color = c))} />
            <ThemeSwatches onPick={(c) => void updateSelectedRuns((r) => void (r.color = c))} />
          </>
        )}
      </Section>
      <Section title="텍스트 윤곽선">
        <Radio name="fmt-tline" label="선 없음" checked={!outline} onChange={() => setEffect("textOutline", () => null, isText)} />
        <Radio name="fmt-tline" label="실선" checked={!!outline} onChange={() => setEffect("textOutline", (cur) => cur ?? { type: "textOutline", color: "#111827", width: 1 }, isText)} />
        {outline && (
          <>
            <ColorAlpha value={outline.color} onCommit={(c) => setEffect("textOutline", (cur) => (cur ? { ...cur, color: c } : null), isText)} />
            <RibbonNumber label="너비" value={outline.width} min={0.25} max={40} step={0.25} suffix="px" onCommit={(width) => setEffect("textOutline", (cur) => (cur ? { ...cur, width } : null), isText)} />
          </>
        )}
      </Section>
    </>
  );
}

const TEXT_SHADOW_PRESETS: { name: string; value: Omit<Extract<Effect, { type: "textShadow" }>, "type"> | null }[] = [
  { name: "그림자 없음", value: null },
  { name: "아래", value: { x: 0, y: 2, blur: 4, color: "rgba(0, 0, 0, 0.35)" } },
  { name: "오른쪽 아래", value: { x: 2, y: 2, blur: 3, color: "rgba(0, 0, 0, 0.4)" } },
  { name: "부드럽게", value: { x: 0, y: 4, blur: 12, color: "rgba(0, 0, 0, 0.3)" } },
];

function TextEffects({ els }: { els: Element[] }) {
  const texts = els.filter(isText);
  const shadow = findEffect(texts[0], "textShadow");
  const neon = findEffect(texts[0], "neon");
  return (
    <>
      <Section title="그림자">
        <div className="bg-row">
          <span>미리 설정</span>
          <select
            value={TEXT_SHADOW_PRESETS.findIndex((p) => (p.value === null ? !shadow : !!shadow && p.value.x === shadow.x && p.value.y === shadow.y && p.value.blur === shadow.blur && p.value.color === shadow.color))}
            onChange={(e) => {
              const p = TEXT_SHADOW_PRESETS[Number(e.target.value)];
              if (p) setEffect("textShadow", () => (p.value ? { type: "textShadow", ...p.value } : null), isText);
            }}
          >
            <option value={-1} disabled>
              사용자 지정
            </option>
            {TEXT_SHADOW_PRESETS.map((p, i) => (
              <option key={p.name} value={i}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {shadow && (
          <ShadowFields
            x={shadow.x}
            y={shadow.y}
            blur={shadow.blur}
            color={shadow.color}
            onChange={(next) => setEffect("textShadow", (cur) => (cur ? { ...cur, ...next } : null), isText)}
          />
        )}
      </Section>
      <Section title="네온 (빛 번짐)">
        <NeonFields neon={neon} />
        <span className="bg-muted">텍스트 상자에서는 글자 둘레가 빛나요.</span>
      </Section>
    </>
  );
}

function TextBox({ els }: { els: Element[] }) {
  const first = els.find(isText);
  const valign = first?.content.type === "text" ? first.content.verticalAlign : "top";
  return (
    <Section title="텍스트 상자">
      <div className="bg-row">
        <span>세로 맞춤</span>
        <select value={valign} onChange={(e) => void updateSelectedText((t) => void (t.verticalAlign = e.target.value as typeof valign))}>
          <option value="top">위쪽</option>
          <option value="middle">중간</option>
          <option value="bottom">아래쪽</option>
        </select>
      </div>
      <TextBoxSection els={els} />
    </Section>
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
    <Section title="코드" defaultOpen={false}>
      <div className="bg-row">
        <button type="button" className="fmt-btn" onClick={() => void copy()}>
          CSS 복사
        </button>
        <span className="bg-muted" role="status">
          {done === "ok" ? "복사했어요" : done === "fail" ? "복사하지 못했어요" : ""}
        </span>
      </div>
    </Section>
  );
}

const pane: PaneDef = { id: "format", title: "서식", Component: FormatPane, width: 300 };
export default pane;
