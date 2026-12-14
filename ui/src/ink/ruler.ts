import type { Pt } from "./geometry.ts";

/** 그리기 눈금자 스텐실 상태 (스테이지 좌표 기준) */
export interface RulerState {
  visible: boolean;
  /** 눈금자 중심 X (스테이지 px) */
  x: number;
  /** 눈금자 중심 Y (스테이지 px) */
  y: number;
  /** 회전 각도 (deg) */
  angleDeg: number;
  /** 길이 (px) */
  length: number;
  /** 폭 (px) */
  width: number;
}

export const DEFAULT_RULER: RulerState = {
  visible: false,
  x: 960,
  y: 540,
  angleDeg: 0,
  length: 900,
  width: 84,
};

/** 각도를 [0, 360) 범위로 정규화 */
export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const m = ((deg % 360) + 360) % 360;
  return m >= 359.9995 || m < 0.0005 ? 0 : Math.round(m * 100) / 100;
}

function basis(ruler: RulerState) {
  const rad = (ruler.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  return { ux, uy, vx: -uy, vy: ux };
}

/** 점 pt 를 눈금자의 지정된 가장자리(-1: 위쪽, 1: 아래쪽) 직선 위로 투영 */
export function projectOntoRulerEdge(pt: Pt, ruler: RulerState, edge: -1 | 1): Pt {
  const { ux, uy, vx, vy } = basis(ruler);
  const dx = pt[0] - ruler.x;
  const dy = pt[1] - ruler.y;
  const u = dx * ux + dy * uy;
  const v = edge * (ruler.width / 2);
  return [ruler.x + u * ux + v * vx, ruler.y + u * uy + v * vy];
}

/** 점이 눈금자의 위/아래 가장자리로부터 threshold 이내면 해당 가장자리와 스냅 좌표 반환 */
export function rulerEdgeSnap(pt: Pt, ruler: RulerState, threshold: number): { edge: -1 | 1; snapped: Pt } | null {
  const { ux, uy, vx, vy } = basis(ruler);
  const dx = pt[0] - ruler.x;
  const dy = pt[1] - ruler.y;
  const u = dx * ux + dy * uy;
  const v = dx * vx + dy * vy;
  if (Math.abs(u) > ruler.length / 2 + 24) return null;
  const halfW = ruler.width / 2;
  const dTop = Math.abs(v + halfW);
  const dBot = Math.abs(v - halfW);
  const edge: -1 | 1 = dTop <= dBot ? -1 : 1;
  const dist = Math.min(dTop, dBot);
  if (dist > threshold) return null;
  return {
    edge,
    snapped: [ruler.x + u * ux + edge * halfW * vx, ruler.y + u * uy + edge * halfW * vy],
  };
}
