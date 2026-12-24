import {
  Ban,
  Box,
  Boxes,
  Copy,
  Film,
  Gauge,
  Layers3,
  Link2,
  Move3d,
  Palette,
  PenLine,
  Rotate3d,
  Route,
  SprayCan,
  Trash2,
  Wand2,
} from "lucide-react";
import { useState } from "react";
import { useIsFrontend } from "../editor/mode.ts";
import { editor, useCurrentSlide, useEditor, useSelectedElements } from "../editor/store.ts";
import type { AmbientEffect, Easing, Element } from "../model.ts";
import { ColorDropdown, MenuItem, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGallery, RibbonGroup, RibbonNumber, RibbonStack } from "../ribbon/components.tsx";
import { applyAmbientToAll, autoMatchMorph, findFx, setAmbient, setSelectionFx, setSlideTransitionKind, updateAmbient } from "./actions.ts";
import { MOTION_PATH_PRESETS, reverseMotionPath } from "./motionPaths.ts";
import {
  AMBIENT_PRESETS,
  ambientFor,
  KEYFRAME_PRESETS,
  MOTION_PRESETS,
  SCENE3D_PRESETS,
  TEXT_PRESETS,
  TRANSITION3D_PRESETS,
  type AmbientPreset,
} from "./presets.ts";
import "./runtime.ts";

/**
 * 효과 리본 그룹. 지금은 임시 "효과" 탭(ribbon/tabs/effects.tsx)에 모여 있고,
 * 나중에 애니메이션/디자인 탭으로 그룹 단위로 옮길 수 있게 각각 독립 컴포넌트로 둔다.
 */

const SOON = "요소를 선택하세요";

function AmbientSwatch({ p }: { p: AmbientPreset }) {
  return (
    <div className="fx-gal-cell">
      <div className={`fx-swatch fx-swatch-${p.kind}`} style={{ background: p.swatch }} />
      <span>{p.label}</span>
    </div>
  );
}

function AmbientOptions({ ambient }: { ambient: AmbientEffect | undefined }) {
  const off = !ambient;
  return (
    <>
      <RibbonStack>
        <RibbonButton icon={SprayCan} label="노이즈" disabled={off} active={!!ambient?.grain} onClick={() => updateAmbient({ grain: !ambient?.grain })} />
        <RibbonButton icon={Move3d} label="마우스 시차" disabled={off} active={!!ambient?.parallax} onClick={() => updateAmbient({ parallax: !ambient?.parallax })} />
        <RibbonButton icon={Ban} label="효과 없음" disabled={off} onClick={() => setAmbient(null)} />
      </RibbonStack>
      <RibbonStack>
        <RibbonNumber label="속도" value={ambient?.speed ?? 1} min={0.1} max={5} step={0.1} suffix="배" disabled={off} onCommit={(v) => updateAmbient({ speed: v })} />
        <RibbonNumber label="양" value={Math.round((ambient?.density ?? 0.5) * 100)} min={0} max={100} step={10} suffix="%" disabled={off} onCommit={(v) => updateAmbient({ density: v / 100 })} />
        <RibbonButton icon={Copy} label="모든 슬라이드에" disabled={off} onClick={() => applyAmbientToAll()} />
      </RibbonStack>
    </>
  );
}

/** 슬라이드 상시 배경 효과 (그라디언트·오로라·입자 등) */
export function AmbientBackgroundGroup() {
  const slide = useCurrentSlide();
  const ambient = slide?.ambient;
  return (
    <RibbonGroup label="움직이는 배경">
      <RibbonGallery
        items={AMBIENT_PRESETS}
        itemWidth={70}
        itemHeight={62}
        render={(p) => <AmbientSwatch p={p} />}
        selected={(p) => ambient?.kind === p.kind}
        onPick={(p) => setAmbient(ambientFor(p, ambient))}
      />
      <AmbientOptions ambient={ambient} />
    </RibbonGroup>
  );
}

/** 요소 상시 모션 (둥실·맥박·빛 번짐·회전·흔들림) */
export function ElementMotionGroup() {
  const sel = useSelectedElements();
  const first = sel[0];
  const cur = findFx(first, "motion");
  const none = sel.length === 0;
  const theme = useEditor((s) => s.doc?.theme.colors);
  return (
    <RibbonGroup label="상시 모션">
      <RibbonGallery
        items={MOTION_PRESETS}
        itemWidth={54}
        itemHeight={62}
        render={(p) => (
          <div className="fx-gal-cell">
            <div className={`fx-motion-demo fx-demo-${p.kind}`} />
            <span>{p.label}</span>
          </div>
        )}
        selected={(p) => cur?.kind === p.kind}
        onPick={(p) =>
          !none && setSelectionFx("motion", (el) => ({ type: "motion", kind: p.kind, speed: findFx(el, "motion")?.speed ?? 1, amount: findFx(el, "motion")?.amount ?? 0.5 }))
        }
      />
      <RibbonStack>
        <RibbonNumber label="속도" value={cur?.speed ?? 1} min={0.1} max={5} step={0.1} suffix="배" disabled={!cur} onCommit={(v) => setSelectionFx("motion", (el) => withMotion(el, { speed: v }))} />
        <RibbonNumber label="세기" value={Math.round((cur?.amount ?? 0.5) * 100)} min={0} max={100} step={10} suffix="%" disabled={!cur} onCommit={(v) => setSelectionFx("motion", (el) => withMotion(el, { amount: v / 100 }))} />
        <RibbonButton icon={Ban} label="모션 없음" disabled={!cur} title={none ? SOON : undefined} onClick={() => setSelectionFx("motion", () => null)} />
      </RibbonStack>
      <RibbonStack>
        <ColorDropdown
          icon={Palette}
          label="빛 색"
          size="small"
          color={cur?.color ?? GLOW_DEFAULT}
          themeColors={theme}
          allowNone
          noneLabel="기본 색"
          disabled={cur?.kind !== "glow"}
          onPick={(c) => setSelectionFx("motion", (el) => withMotion(el, { color: c ?? undefined }))}
        />
      </RibbonStack>
    </RibbonGroup>
  );
}

/** 빛 번짐 기본 색 (runtime/effects/motion.css 의 --sf-fx-color 기본값) */
const GLOW_DEFAULT = "#78c8ff";

function withMotion(el: Element, patch: { speed?: number; amount?: number; color?: string }) {
  const m = findFx(el, "motion");
  if (!m) return null;
  const next = { ...m, ...patch };
  // color 를 비우면 키 자체를 지워 런타임 기본 색을 쓴다
  if ("color" in patch && patch.color === undefined) delete next.color;
  return next;
}

/** 텍스트 효과 (글자 쪼개기·타자기·해독·카운트업) + 선 그리기 */
export function TextEffectGroup() {
  const sel = useSelectedElements();
  const first = sel[0];
  const cur = findFx(first, "textEffect");
  const draw = findFx(first, "drawOn");
  const hasText = sel.some((e) => e.content.type === "text");
  return (
    <RibbonGroup label="텍스트 효과">
      <RibbonGallery
        items={TEXT_PRESETS}
        itemWidth={70}
        itemHeight={62}
        render={(p) => (
          <div className="fx-gal-cell">
            <div className="fx-text-sample">{p.sample}</div>
            <span>{p.label}</span>
          </div>
        )}
        selected={(p) => cur?.kind === p.kind}
        onPick={(p) =>
          hasText &&
          setSelectionFx("textEffect", (el) =>
            el.content.type === "text" ? { type: "textEffect", kind: p.kind, staggerMs: p.staggerMs, durationMs: p.durationMs } : null,
          )
        }
      />
      <RibbonStack>
        {/* 간격: 글자·단어 하나가 나오고 다음이 나오기까지 (0 = 길이에 맞춰 자동) */}
        <RibbonNumber label="길이" value={cur?.durationMs ?? 1200} min={100} max={10000} step={100} suffix="ms" disabled={!cur} onCommit={(v) => setSelectionFx("textEffect", (el) => { const t = findFx(el, "textEffect"); return t ? { ...t, durationMs: v } : null; })} />
        <RibbonNumber label="간격" value={cur?.staggerMs ?? 0} min={0} max={2000} step={10} suffix="ms" disabled={!cur} onCommit={(v) => setSelectionFx("textEffect", (el) => { const t = findFx(el, "textEffect"); return t ? { ...t, staggerMs: v } : null; })} />
        <RibbonButton icon={Ban} label="효과 없음" disabled={!cur} onClick={() => setSelectionFx("textEffect", () => null)} />
        <RibbonButton
          icon={PenLine}
          label="선 그리기"
          title="잉크·선 요소를 그려 나가듯 표시"
          disabled={sel.length === 0}
          active={!!draw}
          onClick={() => setSelectionFx("drawOn", () => (draw ? null : { type: "drawOn", durationMs: 1500 }))}
        />
      </RibbonStack>
    </RibbonGroup>
  );
}

const EASINGS: { value: Easing; label: string }[] = [
  { value: "linear", label: "일정하게" },
  { value: "ease-in-out", label: "부드럽게" },
  { value: "ease-out", label: "점점 느리게" },
];

/**
 * 키프레임·이동 경로. 이동 경로는 두 모드 모두에 보이고,
 * 키프레임 편집·모션 프리셋(CSS 키프레임)은 프론트엔드 모드에서만 보인다.
 */
export function KeyframeGroup() {
  const frontend = useIsFrontend();
  const sel = useSelectedElements();
  const one = sel.length === 1 ? sel[0] : undefined;
  const pane = useEditor((s) => s.rightPane);
  const tool = useEditor((s) => s.tool);
  const path = findFx(one, "motionPath");
  return (
    <RibbonGroup label={frontend ? "키프레임·경로" : "이동 경로"}>
      {frontend && <RibbonButton size="large" icon={Film} label="키프레임 편집" active={pane === "keyframes"} onClick={() => editor().toggleRightPane("keyframes")} />}
      {frontend && <RibbonDropdown size="large" icon={Wand2} label="모션 프리셋" disabled={sel.length === 0}>
        {(close) =>
          KEYFRAME_PRESETS.map((p) => (
            <MenuItem
              key={p.id}
              label={p.label}
              hint={p.repeat ? "반복" : undefined}
              onClick={() => {
                close();
                setSelectionFx("keyframes", () => ({ type: "keyframes", durationMs: p.durationMs, repeat: p.repeat, easing: "ease-in-out", frames: p.frames }));
              }}
            />
          ))
        }
      </RibbonDropdown>}
      <RibbonStack>
        <RibbonDropdown icon={Route} label="경로 프리셋" disabled={!one}>
          {(close) =>
            MOTION_PATH_PRESETS.map((p) => (
              <MenuItem
                key={p.id}
                label={p.label}
                hint={p.loop ? "루프" : undefined}
                onClick={() => {
                  close();
                  setSelectionFx("motionPath", () => ({
                    type: "motionPath",
                    points: p.points,
                    durationMs: 2200,
                    repeat: p.loop,
                    autoRotate: false,
                    easing: "ease-in-out",
                  }));
                }}
              />
            ))
          }
        </RibbonDropdown>
        <RibbonButton
          icon={Route}
          label="꺾은선 경로"
          title="클릭으로 점 추가, 더블클릭·Enter 로 끝내기, Esc 취소"
          disabled={!one}
          active={tool === "motion-path"}
          onClick={() => editor().setTool(tool === "motion-path" ? "select" : "motion-path")}
        />
        <RibbonButton
          icon={PenLine}
          label="자유곡선 경로"
          title="마우스를 끌어 직접 이동 경로를 그립니다"
          disabled={!one}
          active={tool === "motion-path-free"}
          onClick={() => editor().setTool(tool === "motion-path-free" ? "select" : "motion-path-free")}
        />
      </RibbonStack>
      <RibbonStack>
        <RibbonDropdown icon={Gauge} label="경로 옵션" disabled={!path}>
          {(close) => (
            <>
              {EASINGS.map((e) => (
                <MenuItem key={e.value} label={e.label} checked={path?.easing === e.value} onClick={() => { close(); setSelectionFx("motionPath", (el) => { const p = findFx(el, "motionPath"); return p ? { ...p, easing: e.value } : null; }); }} />
              ))}
              <MenuSeparator />
              <MenuItem label="반복" checked={!!path?.repeat} onClick={() => { close(); setSelectionFx("motionPath", (el) => { const p = findFx(el, "motionPath"); return p ? { ...p, repeat: !p.repeat } : null; }); }} />
              <MenuItem label="진행 방향으로 회전" checked={!!path?.autoRotate} onClick={() => { close(); setSelectionFx("motionPath", (el) => { const p = findFx(el, "motionPath"); return p ? { ...p, autoRotate: !p.autoRotate } : null; }); }} />
              <MenuItem label="경로 방향 반전" onClick={() => { close(); setSelectionFx("motionPath", (el) => { const p = findFx(el, "motionPath"); return p ? { ...p, points: reverseMotionPath(p.points) } : null; }); }} />
            </>
          )}
        </RibbonDropdown>
        <RibbonNumber
          label="경로 길이"
          value={Math.round((path?.durationMs ?? 2200) / 100) / 10}
          min={0.1}
          max={120}
          step={0.1}
          suffix="초"
          width={52}
          disabled={!path}
          onCommit={(v) => setSelectionFx("motionPath", (el) => { const p = findFx(el, "motionPath"); return p ? { ...p, durationMs: Math.round(v * 1000) } : null; })}
        />
        <RibbonButton icon={Trash2} label="경로 지우기" disabled={!path} onClick={() => setSelectionFx("motionPath", () => null)} />
      </RibbonStack>
    </RibbonGroup>
  );
}

/** 3D: 배경 장면, 기울이기, 입체 텍스트 */
export function ThreeDGroup() {
  const slide = useCurrentSlide();
  const sel = useSelectedElements();
  const first = sel[0];
  const tilt = findFx(first, "tilt");
  const extrude = findFx(first, "extrude");
  const theme = useEditor((s) => s.doc?.theme.colors);
  return (
    <RibbonGroup label="3D">
      <RibbonGallery
        items={SCENE3D_PRESETS}
        itemWidth={70}
        itemHeight={62}
        render={(p) => <AmbientSwatch p={p} />}
        selected={(p) => slide?.ambient?.kind === p.kind}
        onPick={(p) => setAmbient(ambientFor(p, slide?.ambient))}
      />
      <RibbonStack>
        <RibbonButton icon={Rotate3d} label="3D 기울이기" title="마우스를 따라 기울어짐" disabled={sel.length === 0} active={!!tilt} onClick={() => setSelectionFx("tilt", () => (tilt ? null : { type: "tilt", maxDeg: 14 }))} />
        <RibbonButton
          icon={Box}
          label="입체 텍스트"
          disabled={sel.length === 0}
          active={!!extrude}
          onClick={() => setSelectionFx("extrude", () => (extrude ? null : { type: "extrude", depth: 8, color: "#3730a3", spin: false }))}
        />
        <RibbonButton
          icon={Boxes}
          label="입체 회전"
          disabled={!extrude}
          active={!!extrude?.spin}
          onClick={() => setSelectionFx("extrude", (el) => { const x = findFx(el, "extrude"); return x ? { ...x, spin: !x.spin } : null; })}
        />
      </RibbonStack>
      <RibbonStack>
        <RibbonNumber
          label="기울기"
          value={tilt?.maxDeg ?? 14}
          min={1}
          max={45}
          step={1}
          suffix="°"
          width={48}
          disabled={!tilt}
          onCommit={(v) => setSelectionFx("tilt", (el) => (findFx(el, "tilt") ? { type: "tilt", maxDeg: v } : null))}
        />
        <RibbonNumber
          label="깊이"
          value={extrude?.depth ?? 8}
          min={1}
          max={40}
          step={1}
          suffix="px"
          width={48}
          disabled={!extrude}
          onCommit={(v) => setSelectionFx("extrude", (el) => { const x = findFx(el, "extrude"); return x ? { ...x, depth: v } : null; })}
        />
        <ColorDropdown
          icon={Palette}
          label="입체 색"
          size="small"
          color={extrude?.color ?? "#3730a3"}
          themeColors={theme}
          disabled={!extrude}
          onPick={(c) => c && setSelectionFx("extrude", (el) => { const x = findFx(el, "extrude"); return x ? { ...x, color: c } : null; })}
        />
      </RibbonStack>
    </RibbonGroup>
  );
}

/** 모프·3D 전환 (현재 슬라이드로 들어오는 전환) */
export function MorphTransitionGroup() {
  const slide = useCurrentSlide();
  const sel = useSelectedElements();
  const key = findFx(sel[0], "morphKey")?.key;
  const isFirst = useEditor((s) => s.doc?.slides[0]?.id === s.currentSlideId);
  return (
    <RibbonGroup label="모프·3D 전환">
      <RibbonGallery
        items={TRANSITION3D_PRESETS}
        itemWidth={58}
        itemHeight={62}
        render={(p) => (
          <div className="fx-gal-cell">
            <div className={`fx-trans-demo fx-trans-${p.kind}`}>
              <i />
              <i />
            </div>
            <span>{p.label}</span>
          </div>
        )}
        selected={(p) => slide?.transition.kind === p.kind}
        onPick={(p) => setSlideTransitionKind(p.kind)}
      />
      <RibbonStack>
        <RibbonButton icon={Link2} label="자동 짝 맞춤" title="이전 슬라이드와 내용이 같은 요소를 모프로 연결" disabled={isFirst} onClick={() => autoMatchMorph()} />
        <RibbonDropdown icon={Layers3} label={key ? `짝 키: ${key}` : "짝 키 지정"} title="같은 키를 가진 요소가 슬라이드 사이에서 이어서 움직입니다" disabled={sel.length !== 1}>
          {(close) => <MorphKeyForm initial={key ?? ""} close={close} />}
        </RibbonDropdown>
      </RibbonStack>
    </RibbonGroup>
  );
}

function MorphKeyForm({ initial, close }: { initial: string; close: () => void }) {
  const [v, setV] = useState(initial);
  const commit = () => {
    close();
    setSelectionFx("morphKey", () => (v.trim() ? { type: "morphKey", key: v.trim() } : null));
  };
  return (
    <div className="fx-key-form">
      <label>모프 짝 키 (비우면 해제)</label>
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit()} />
      <button type="button" onClick={commit}>
        확인
      </button>
    </div>
  );
}
