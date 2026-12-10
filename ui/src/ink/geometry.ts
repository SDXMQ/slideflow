import { defaultStyle, type Element, type Stroke } from "../model.ts";

/** 잉크 계산 (경로 스무딩, 좌표 변환, 히트 테스트) */

export type Pt = [number, number];

const fmt = (v: number) => {
  const s = (Math.round(v * 100) / 100).toString();
  return s === "-0" ? "0" : s;
};

/**
 * 점 목록 → 부드러운 SVG 경로. 코어 `export::html::ink_path` 와 같은 알고리즘
 * (중간점을 끝점으로 하는 2차 베지어 연결).
 */
export function inkPath(pts: Pt[]): string {
  const p = (q: Pt) => `${fmt(q[0])} ${fmt(q[1])}`;
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${p(pts[0])}l0 0`;
  if (pts.length === 2) return `M${p(pts[0])}L${p(pts[1])}`;
  let d = `M${p(pts[0])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const c = pts[i];
    const n = pts[i + 1];
    d += `Q${p(c)} ${p([(c[0] + n[0]) / 2, (c[1] + n[1]) / 2])}`;
  }
  return d + `L${p(pts[pts.length - 1])}`;
}

export type StrokeStyle = Omit<Stroke, "points">;

/**
 * 스테이지 좌표 획 하나로 잉크 요소를 만든다. frame = 획 경계 + 굵기 절반 여유,
 * view 크기 = frame 크기 (그래서 생성 직후엔 1:1).
 */
export function strokeElement(stagePts: Pt[], style: StrokeStyle): Omit<Element, "id"> {
  const xs = stagePts.map((p) => p[0]);
  const ys = stagePts.map((p) => p[1]);
  const pad = style.width / 2 + 2;
  const x = Math.floor(Math.min(...xs) - pad);
  const y = Math.floor(Math.min(...ys) - pad);
  const w = Math.max(1, Math.ceil(Math.max(...xs) + pad) - x);
  const h = Math.max(1, Math.ceil(Math.max(...ys) + pad) - y);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    frame: { x, y, w, h, rotation: 0 },
    style: defaultStyle(),
    effects: [],
    animations: [],
    content: {
      type: "ink",
      viewWidth: w,
      viewHeight: h,
      strokes: [{ ...style, points: stagePts.map((p) => [r1(p[0] - x), r1(p[1] - y)] as Pt) }],
    },
  };
}

/** 잉크 요소의 획들을 스테이지 좌표로 (frame 스케일·회전 반영). 잉크가 아니면 [] */
export function inkStageStrokes(el: Element): { pts: Pt[]; width: number }[] {
  if (el.content.type !== "ink") return [];
  const { viewWidth, viewHeight, strokes } = el.content;
  const f = el.frame;
  const sx = f.w / Math.max(viewWidth, 1);
  const sy = f.h / Math.max(viewHeight, 1);
  const r = (f.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const toStage = ([x, y]: Pt): Pt => {
    const lx = x * sx - f.w / 2;
    const ly = y * sy - f.h / 2;
    return [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos];
  };
  const k = Math.sqrt(sx * sy);
  return strokes.map((s) => ({ pts: s.points.map(toStage), width: s.width * k }));
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** 점 p 가 획(굵기 포함)에서 r 이내인가 */
export function hitsStroke(p: Pt, stroke: { pts: Pt[]; width: number }, r: number): boolean {
  const lim = stroke.width / 2 + r;
  const { pts } = stroke;
  if (pts.length === 1) return Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) <= lim;
  for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= lim) return true;
  return false;
}

/** 다각형 안쪽 판정 (ray casting) */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
