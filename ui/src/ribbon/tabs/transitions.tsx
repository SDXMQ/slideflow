import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  Blend,
  CopyCheck,
  Droplets,
  Eye,
  FlipHorizontal2,
  Layers,
  MoveRight,
  PanelLeftOpen,
  Paintbrush,
  SlidersHorizontal,
  ZoomIn,
  Columns2,
  Zap,
  Barcode,
  Circle,
  DoorOpen,
  GalleryHorizontal,
  MoveHorizontal,
  FerrisWheel,
  ArrowRightLeft,
  Rotate3d,
  AppWindow,
  Orbit,
  Plane,
  type LucideIcon,
} from "lucide-react";
import { batch } from "../../editor/actions.ts";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { Transition, TransitionDirection, TransitionKind, TransitionSound } from "../../model.ts";
import { previewTransition } from "../../slideshow/preview.ts";
import { SlideFlow } from "../../slideshow/runtime.ts";
import { MenuHeader, MenuItem, RibbonButton, RibbonDropdown, RibbonGallery, RibbonGroup, RibbonNumber, RibbonRow, RibbonSelect, RibbonStack } from "../components.tsx";
import { MorphTransitionGroup } from "../../effects/groups.tsx";
import type { RibbonTabDef } from "../registry.ts";
import { RibbonCheck } from "../sfxControls.tsx";
import { Advanced } from "../../editor/mode.ts";

/** 전환 갤러리 (런타임 전환 이름과 1:1) */
export const TRANSITIONS: { kind: TransitionKind; label: string; icon: LucideIcon; directional?: boolean }[] = [
  { kind: "none", label: "없음", icon: Ban },
  { kind: "fade", label: "페이드", icon: Blend },
  { kind: "slide", label: "밀어내기", icon: MoveRight, directional: true },
  { kind: "cover", label: "덮기", icon: Layers, directional: true },
  { kind: "reveal", label: "나타내기", icon: PanelLeftOpen, directional: true },
  { kind: "wipe", label: "닦아내기", icon: Paintbrush, directional: true },
  { kind: "zoom", label: "확대/축소", icon: ZoomIn },
  { kind: "flip", label: "뒤집기", icon: FlipHorizontal2, directional: true },
  { kind: "blur", label: "흐리게", icon: Droplets },
  { kind: "split", label: "나누기", icon: Columns2, directional: true },
  { kind: "flash", label: "깜박이기", icon: Zap },
  { kind: "random-bars", label: "실선 무늬", icon: Barcode, directional: true },
  { kind: "shape", label: "도형", icon: Circle },
  { kind: "doors", label: "문", icon: DoorOpen, directional: true },
  { kind: "gallery", label: "갤러리", icon: GalleryHorizontal, directional: true },
  // 동적 콘텐츠: 배경은 그대로 두고 내용만 움직인다
  { kind: "pan", label: "이동", icon: MoveHorizontal, directional: true },
  { kind: "ferris", label: "관람차", icon: FerrisWheel, directional: true },
  { kind: "conveyor", label: "컨베이어", icon: ArrowRightLeft, directional: true },
  { kind: "rotate", label: "회전", icon: Rotate3d, directional: true },
  { kind: "window", label: "창", icon: AppWindow, directional: true },
  { kind: "orbit", label: "궤도", icon: Orbit, directional: true },
  { kind: "fly-through", label: "날기", icon: Plane },
];

const DIRECTIONS: { value: TransitionDirection; label: string; icon: LucideIcon }[] = [
  { value: "from-right", label: "오른쪽에서", icon: ArrowLeft },
  { value: "from-left", label: "왼쪽에서", icon: ArrowRight },
  { value: "from-bottom", label: "아래에서", icon: ArrowUp },
  { value: "from-top", label: "위에서", icon: ArrowDown },
];

const SOUNDS: { value: TransitionSound; label: string }[] = [
  { value: "none", label: "[소리 없음]" },
  { value: "chime", label: "차임" },
  { value: "click", label: "딸깍" },
  { value: "whoosh", label: "바람" },
  { value: "pop", label: "뽁" },
  { value: "bell", label: "종" },
];

function TransitionsTab() {
  const slide = useCurrentSlide();
  const slides = useEditor((s) => s.doc?.slides);
  const t = slide?.transition;
  const info = TRANSITIONS.find((x) => x.kind === t?.kind);

  const set = (patch: Partial<Transition>) => {
    if (!slide) return;
    editor().apply({ type: "setSlideTransition", slideId: slide.id, transition: { ...slide.transition, ...patch } });
  };
  const applyAll = () => {
    if (!slide || !slides) return;
    editor().apply(batch(slides.map((s) => ({ type: "setSlideTransition", slideId: s.id, transition: { ...slide.transition } }))));
  };

  return (
    <>
      <RibbonGroup label="미리 보기">
        <RibbonButton size="large" icon={Eye} label="미리 보기" disabled={!slide} onClick={previewTransition} />
      </RibbonGroup>
      <RibbonGroup label="이 슬라이드로 전환">
        <RibbonGallery
          items={TRANSITIONS}
          itemWidth={66}
          itemHeight={62}
          selected={(it) => it.kind === t?.kind}
          onPick={(it) => set({ kind: it.kind })}
          render={(it) => (
            <span className="sfx-gal-cell">
              <it.icon size={22} strokeWidth={1.5} />
              <span>{it.label}</span>
            </span>
          )}
        />
        <RibbonDropdown size="large" icon={SlidersHorizontal} label="효과 옵션" disabled={!slide || !info?.directional}>
          {(close) => (
            <>
              <MenuHeader>방향</MenuHeader>
              {DIRECTIONS.map((d) => (
                <MenuItem
                  key={d.value}
                  icon={d.icon}
                  label={d.label}
                  checked={t?.direction === d.value}
                  onClick={() => {
                    set({ direction: d.value });
                    close();
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>
      <RibbonGroup label="타이밍" advanced>
        <RibbonStack>
          <RibbonRow>
            <span className="sfx-label">소리:</span>
            <RibbonSelect
              value={t?.sound ?? "none"}
              width={110}
              disabled={!slide}
              options={SOUNDS}
              onChange={(v) => {
                set({ sound: v as TransitionSound });
                if (v !== "none") SlideFlow.playSound(v);
              }}
            />
          </RibbonRow>
          <RibbonNumber
            label="기간:"
            value={(t?.durationMs ?? 500) / 1000}
            min={0}
            max={10}
            step={0.25}
            suffix="초"
            disabled={!slide || t?.kind === "none"}
            onCommit={(v) => set({ durationMs: Math.round(v * 1000) })}
          />
          <RibbonButton icon={CopyCheck} label="모두 적용" title="이 슬라이드의 전환을 모든 슬라이드에 적용" disabled={!slide} onClick={applyAll} />
        </RibbonStack>
        <RibbonStack>
          <span className="sfx-label">화면 전환</span>
          <RibbonCheck label="마우스를 클릭할 때" checked={t?.advanceOnClick ?? true} disabled={!slide} onChange={(v) => set({ advanceOnClick: v })} />
          <RibbonRow>
            <RibbonCheck
              label="다음 시간 후:"
              checked={t?.advanceAfterMs != null}
              disabled={!slide}
              onChange={(v) => set({ advanceAfterMs: v ? (t?.advanceAfterMs ?? 5000) : null })}
            />
            <RibbonNumber
              value={(t?.advanceAfterMs ?? 0) / 1000}
              min={0}
              max={3600}
              step={0.5}
              suffix="초"
              width={56}
              disabled={!slide || t?.advanceAfterMs == null}
              onCommit={(v) => set({ advanceAfterMs: Math.round(v * 1000) })}
            />
          </RibbonRow>
        </RibbonStack>
      </RibbonGroup>
      <Advanced>
        <MorphTransitionGroup />
      </Advanced>
    </>
  );
}

const tab: RibbonTabDef = { id: "transitions", label: "전환", order: 50, Component: TransitionsTab };
export default tab;
