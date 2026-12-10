import { create } from "zustand";
import { batch } from "../editor/actions.ts";
import { currentSlide, editor } from "../editor/store.ts";
import type { Animation, Command, Frame, Id, MoveTarget } from "../model.ts";
import { maxOrder, useAnimSel } from "./sequence.ts";

/**
 * 움직임 녹화와 표·캔버스 사이 공유 상태.
 * - recording: 켜져 있으면 캔버스에서 요소를 끌거나 크기·각도를 바꿔도 요소는 그대로 두고,
 *   그 자리로 "움직이기" 애니메이션을 다음 클릭에 더한다.
 * - hoverEl: 표의 행에 마우스를 올린 요소 (캔버스가 테두리로 표시)
 */
interface RecState {
  recording: boolean;
  hoverEl: Id | null;
  setRecording: (on: boolean) => void;
  setHover: (id: Id | null) => void;
}

export const useAnimRec = create<RecState>()((set) => ({
  recording: false,
  hoverEl: null,
  setRecording: (recording) => set({ recording }),
  setHover: (hoverEl) => set({ hoverEl }),
}));

const r2 = (v: number) => Math.round(v * 100) / 100;

/** 원래 frame → 바뀐 frame 을 움직임 도착 상태로 */
export function frameToTarget(base: Frame, to: Frame, opacity = 1): MoveTarget {
  return {
    x: Math.round(to.x + to.w / 2 - (base.x + base.w / 2)),
    y: Math.round(to.y + to.h / 2 - (base.y + base.h / 2)),
    scaleX: r2(to.w / Math.max(1, base.w)),
    scaleY: r2(to.h / Math.max(1, base.h)),
    rotate: Math.round(to.rotation - base.rotation),
    opacity,
  };
}

/** 움직임 도착 상태 → 캔버스에 그릴 frame */
export function targetToFrame(base: Frame, t: MoveTarget): Frame {
  const w = base.w * t.scaleX;
  const h = base.h * t.scaleY;
  return {
    x: base.x + base.w / 2 + t.x - w / 2,
    y: base.y + base.h / 2 + t.y - h / 2,
    w,
    h,
    rotation: base.rotation + t.rotate,
  };
}

/** 녹화: 끌어 놓은 요소들을 다음 클릭의 움직임으로 (여러 개면 함께) */
export async function recordMoves(frames: [Id, Frame][]) {
  const slide = currentSlide();
  if (!slide) return;
  let order = maxOrder(slide) + 1;
  const cmds: Command[] = [];
  let last: { elementId: Id; index: number } | null = null;
  frames.forEach(([id, f], i) => {
    const el = slide.elements.find((e) => e.id === id);
    if (!el) return;
    const anim: Animation = {
      preset: "move-to",
      trigger: i === 0 ? "on-click" : "with-previous",
      delayMs: 0,
      durationMs: 800,
      easing: "ease-in-out",
      order: order++,
      to: frameToTarget(el.frame, f),
    };
    cmds.push({
      type: "setAnimations",
      elementId: id,
      animations: [...el.animations, anim],
    });
    last = { elementId: id, index: el.animations.length };
  });
  if (!cmds.length) return;
  await editor().apply(batch(cmds));
  useAnimSel.getState().setSel(last);
}
