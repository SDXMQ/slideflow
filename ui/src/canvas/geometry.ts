import type { Frame } from "../model.ts";

/** 회전·리사이즈·스냅 계산 (DESIGN §3: 회전된 요소 리사이즈는 로컬 좌표계로 역변환) */

const rad = (deg: number) => (deg * Math.PI) / 180;

export function rotate(x: number, y: number, deg: number) {
  const r = rad(deg);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
}

/** 리사이즈 핸들 방향: dx, dy ∈ {-1, 0, 1} (예: 오른쪽 아래 = 1,1) */
export interface Handle {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
}

export const HANDLES: (Handle & { cursor: string })[] = [
  { dx: -1, dy: -1, cursor: "nwse-resize" },
  { dx: 0, dy: -1, cursor: "ns-resize" },
  { dx: 1, dy: -1, cursor: "nesw-resize" },
  { dx: 1, dy: 0, cursor: "ew-resize" },
  { dx: 1, dy: 1, cursor: "nwse-resize" },
  { dx: 0, dy: 1, cursor: "ns-resize" },
  { dx: -1, dy: 1, cursor: "nesw-resize" },
  { dx: -1, dy: 0, cursor: "ew-resize" },
];

/**
 * 시작 frame과 스테이지 좌표 이동량으로 새 frame 계산.
 * 반대쪽 핸들(또는 변)은 고정, keepRatio면 비율 유지, fromCenter면 중심 고정.
 */
export function resizeFrame(
  start: Frame,
  h: Handle,
  worldDx: number,
  worldDy: number,
  keepRatio: boolean,
  fromCenter = false,
): Frame {
  const local = rotate(worldDx, worldDy, -start.rotation);
  const k = fromCenter ? 2 : 1;
  let w = start.w + h.dx * local.x * k;
  let hh = start.h + h.dy * local.y * k;

  if (keepRatio && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    if (h.dx !== 0 && h.dy !== 0) {
      // 모서리: 더 많이 움직인 축을 따른다
      if (Math.abs(w / start.w) > Math.abs(hh / start.h)) hh = w / ratio;
      else w = hh * ratio;
    } else if (h.dx !== 0) hh = w / ratio;
    else w = hh * ratio;
  }
  w = Math.max(1, w);
  hh = Math.max(1, hh);

  // 고정점 기준으로 중심 이동량(로컬) → 월드
  const dw = w - start.w;
  const dh = hh - start.h;
  const shift = fromCenter ? { x: 0, y: 0 } : rotate((h.dx * dw) / 2, (h.dy * dh) / 2, start.rotation);
  // 비율 유지로 변(edge) 핸들이 다른 축도 바꿀 때는 그 축 중심 고정
  const cx = start.x + start.w / 2 + shift.x;
  const cy = start.y + start.h / 2 + shift.y;
  return { x: cx - w / 2, y: cy - hh / 2, w, h: hh, rotation: start.rotation };
}

/** 중심 기준 포인터 각도 → 회전값(도). snap이면 15도 단위 */
export function rotationFromPointer(frame: Frame, px: number, py: number, snap: boolean): number {
  const cx = frame.x + frame.w / 2;
  const cy = frame.y + frame.h / 2;
  let deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
  if (snap) deg = Math.round(deg / 15) * 15;
  return ((deg % 360) + 360) % 360;
}

/** 회전 포함 축 정렬 경계 상자 */
export function boundsOf(frames: Frame[]) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const f of frames) {
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = rotate((sx * f.w) / 2, (sy * f.h) / 2, f.rotation);
      x1 = Math.min(x1, cx + p.x);
      y1 = Math.min(y1, cy + p.y);
      x2 = Math.max(x2, cx + p.x);
      y2 = Math.max(y2, cy + p.y);
    }
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export interface SnapResult {
  dx: number;
  dy: number;
  /** 표시할 가이드 선 (스테이지 좌표). v: x값, h: y값 */
  guides: { v: number[]; h: number[] };
}

/**
 * 이동 중인 상자(bx,by,bw,bh)를 후보 선(xs, ys)에 붙인다.
 * threshold는 스테이지 px (화면 6px / scale 정도).
 */
export function snapBox(
  box: { x: number; y: number; w: number; h: number },
  xs: number[],
  ys: number[],
  threshold: number,
): SnapResult {
  const pick = (edges: number[], cands: number[]) => {
    let best: { d: number; at: number } | null = null;
    for (const e of edges)
      for (const c of cands) {
        const d = c - e;
        if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: c };
      }
    return best;
  };
  const bx = pick([box.x, box.x + box.w / 2, box.x + box.w], xs);
  const by = pick([box.y, box.y + box.h / 2, box.y + box.h], ys);
  return {
    dx: bx?.d ?? 0,
    dy: by?.d ?? 0,
    guides: { v: bx ? [bx.at] : [], h: by ? [by.at] : [] },
  };
}

export const round2 = (v: number) => Math.round(v * 100) / 100;
export const roundFrame = (f: Frame): Frame => ({
  x: round2(f.x),
  y: round2(f.y),
  w: round2(f.w),
  h: round2(f.h),
  rotation: round2(f.rotation),
});
