import type { AmbientEffect, AmbientKind, MotionKeyframe, MotionKind, TextEffectKind, TransitionKind } from "../model.ts";

/**
 * JS 효과 프리셋 (원클릭 기본값). 내보낸 HTML 에서만 움직이고 에디터 캔버스는 정지 화면.
 * 색 기본값은 코어 export/effects.rs `default_colors` 와 같게 둔다 (colors 를 비우면 코어 기본값).
 */

export interface AmbientPreset {
  kind: AmbientKind;
  label: string;
  /** 갤러리 미리보기 배경 (CSS) */
  swatch: string;
  /** 기본 설정 */
  defaults?: Partial<AmbientEffect>;
}

const dots = (c: string, bg: string, gap = 14) =>
  `radial-gradient(circle, ${c} 1.5px, transparent 2px) 0 0/${gap}px ${gap}px, ${bg}`;

export const AMBIENT_PRESETS: AmbientPreset[] = [
  { kind: "gradient", label: "흐르는 그라디언트", swatch: "linear-gradient(120deg,#ff6b6b,#7f5af0,#2cb67d,#3da9fc)" },
  {
    kind: "aurora",
    label: "오로라",
    swatch: "radial-gradient(60% 80% at 15% 10%,#2cb67d,transparent 65%),radial-gradient(55% 75% at 85% 15%,#7f5af0,transparent 65%),radial-gradient(70% 60% at 50% 110%,#3da9fc,transparent 70%),#070b1a",
    defaults: { grain: true },
  },
  {
    kind: "mesh",
    label: "메시 그라디언트",
    swatch: "radial-gradient(at 0% 0%,#ffd6e0,transparent 60%),radial-gradient(at 100% 0%,#c3f0ca,transparent 60%),radial-gradient(at 0% 100%,#cde7ff,transparent 60%),radial-gradient(at 100% 100%,#e9d8ff,transparent 60%),#ffd6e0",
  },
  { kind: "stars", label: "별밤", swatch: dots("#fff", "linear-gradient(#04060f,#1b1f4a)", 11), defaults: { density: 0.6 } },
  { kind: "snow", label: "눈", swatch: dots("#fff", "linear-gradient(#5b6b8c,#24314d)", 12) },
  { kind: "bokeh", label: "보케", swatch: "radial-gradient(circle at 30% 40%,#ffd16699 0 12px,transparent 13px),radial-gradient(circle at 70% 60%,#ff8ba799 0 16px,transparent 17px),#2a2140" },
  { kind: "dots", label: "점 네트워크", swatch: dots("#7f5af0", "#f4f2ff", 12) },
  { kind: "confetti", label: "색종이", swatch: "linear-gradient(45deg,#ff6b6b 0 10%,transparent 10% 30%,#ffd166 30% 38%,transparent 38% 60%,#2cb67d 60% 68%,transparent 68%),#fff" },
  { kind: "grain", label: "노이즈", swatch: "repeating-radial-gradient(circle at 30% 30%,#0002 0 1px,#fff0 1px 3px),#e9e6df" },
];

export const SCENE3D_PRESETS: AmbientPreset[] = [
  {
    kind: "shapes3d",
    label: "3D 도형",
    swatch: "conic-gradient(from 45deg at 50% 50%,#7f5af0 0 25%,#2cb67d 0 50%,#3da9fc 0 75%,#ff8ba7 0) center/18px 18px no-repeat,radial-gradient(circle at 50% 40%,#1a1f3a,#05060d 75%)",
    defaults: { density: 0.5 },
  },
  { kind: "particles3d", label: "3D 입자", swatch: dots("#3da9fc", "radial-gradient(circle at 50% 40%,#1a1f3a,#05060d 75%)", 8), defaults: { density: 0.6 } },
];

export function ambientFor(p: AmbientPreset, prev?: AmbientEffect): AmbientEffect {
  return {
    kind: p.kind,
    colors: [],
    speed: prev?.speed ?? 1,
    density: p.defaults?.density ?? prev?.density ?? 0.5,
    grain: p.defaults?.grain ?? prev?.grain ?? false,
    parallax: prev?.parallax ?? false,
  };
}

export const MOTION_PRESETS: { kind: MotionKind; label: string }[] = [
  { kind: "float", label: "둥실" },
  { kind: "pulse", label: "맥박" },
  { kind: "glow", label: "빛 번짐" },
  { kind: "spin", label: "회전" },
  { kind: "sway", label: "흔들림" },
];

export const TEXT_PRESETS: { kind: TextEffectKind; label: string; sample: string; durationMs: number; staggerMs: number }[] = [
  { kind: "split-letters", label: "글자씩 나타나기", sample: "A b c", durationMs: 1200, staggerMs: 0 },
  { kind: "split-words", label: "단어씩 나타나기", sample: "하나 둘", durationMs: 1200, staggerMs: 0 },
  { kind: "typewriter", label: "타자기", sample: "타자|", durationMs: 1500, staggerMs: 60 },
  { kind: "scramble", label: "해독", sample: "#x9K", durationMs: 1400, staggerMs: 0 },
  { kind: "count-up", label: "숫자 카운트업", sample: "0→99", durationMs: 1600, staggerMs: 0 },
];

const kf = (offset: number, p: Partial<MotionKeyframe> = {}): MotionKeyframe => ({ offset, x: 0, y: 0, scale: 1, rotate: 0, opacity: 1, ...p });

export const KEYFRAME_PRESETS: { id: string; label: string; durationMs: number; repeat: boolean; frames: MotionKeyframe[] }[] = [
  { id: "bounce", label: "통통 튀기", durationMs: 1200, repeat: true, frames: [kf(0), kf(0.5, { y: -60, scale: 1.05 }), kf(1)] },
  { id: "drift", label: "좌우 왕복", durationMs: 3000, repeat: true, frames: [kf(0), kf(0.5, { x: 120 }), kf(1)] },
  { id: "pop", label: "튀어나오기", durationMs: 800, repeat: false, frames: [kf(0, { scale: 0.3, opacity: 0 }), kf(0.7, { scale: 1.15 }), kf(1)] },
  { id: "swing", label: "기울며 들어오기", durationMs: 1000, repeat: false, frames: [kf(0, { x: -200, rotate: -20, opacity: 0 }), kf(1)] },
];

export const TRANSITION3D_PRESETS: { kind: TransitionKind; label: string }[] = [
  { kind: "morph", label: "모프" },
  { kind: "cube", label: "정육면체" },
  { kind: "flip3d", label: "3D 뒤집기" },
  { kind: "tilt", label: "기울기" },
];

export const newKeyframe = kf;
