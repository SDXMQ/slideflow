import type { Frame } from "../model.ts";
import type { Pt } from "./geometry.ts";
import { normalizeAngleDeg } from "./ruler.ts";

export type RecognizedShapeKind = "line" | "ellipse" | "rect" | "triangle" | "diamond";

export interface RecognizedShape {
  kind: RecognizedShapeKind;
  frame: Frame;
}

function pointSegmentDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const a = pts[0];
  const b = pts[pts.length - 1];
  let bestDist = -1;
  let bestIdx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointSegmentDist(pts[i], a, b);
    if (d > bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  if (bestDist > eps) {
    const left = rdp(pts.slice(0, bestIdx + 1), eps);
    const right = rdp(pts.slice(bestIdx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

function simplifyClosedPolygon(pts: Pt[], cx: number, cy: number, diag: number): Pt[] {
  // 시작/끝 이음새에서 불필요한 꼭짓점이 쪼개지지 않도록 중심에서 가장 먼 점에서 시작
  let farIdx = 0;
  let farD = -1;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - cx, pts[i][1] - cy);
    if (d > farD) {
      farD = d;
      farIdx = i;
    }
  }
  const rotated = [...pts.slice(farIdx), ...pts.slice(0, farIdx), pts[farIdx]];
  const poly = rdp(rotated, Math.max(10, diag * 0.065)).slice(0, -1);

  // 인접한 짧은 변 병합
  const minEdge = Math.max(14, diag * 0.12);
  const merged: Pt[] = [];
  for (const p of poly) {
    const prev = merged[merged.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= minEdge) merged.push(p);
  }
  if (merged.length > 2 && Math.hypot(merged[0][0] - merged[merged.length - 1][0], merged[0][1] - merged[merged.length - 1][1]) < minEdge) {
    merged.pop();
  }

  // 거의 일직선(180도 ±22도)에 놓인 중간 꼭짓점 정리
  const cleaned: Pt[] = [];
  const n = merged.length;
  for (let i = 0; i < n; i++) {
    const a = merged[(i - 1 + n) % n];
    const b = merged[i];
    const c = merged[(i + 1) % n];
    const v1x = a[0] - b[0];
    const v1y = a[1] - b[1];
    const v2x = c[0] - b[0];
    const v2y = c[1] - b[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 > 0 && l2 > 0) {
      const sinA = Math.abs(v1x * v2y - v1y * v2x) / (l1 * l2);
      const dot = v1x * v2x + v1y * v2y;
      if (dot < 0 && sinA < 0.36) continue;
    }
    cleaned.push(b);
  }
  return cleaned;
}

/** 손으로 그린 단일 획을 기본 도형(직선·타원·사각형·삼각형·마름모)으로 인식. 인식 불가 시 null */
export function recognizeInkShape(pts: Pt[]): RecognizedShape | null {
  if (pts.length < 4) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let pathLen = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (i > 0) pathLen += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (pathLen < 28 || (w < 20 && h < 20)) return null;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const endDist = Math.hypot(last[0] - first[0], last[1] - first[1]);

  // 1. 직선 판정
  if (endDist >= 24 && endDist / pathLen >= 0.9) {
    let maxDev = 0;
    for (const p of pts) {
      const d = pointSegmentDist(p, first, last);
      if (d > maxDev) maxDev = d;
    }
    if (maxDev <= Math.max(10, endDist * 0.08)) {
      const cx = (first[0] + last[0]) / 2;
      const cy = (first[1] + last[1]) / 2;
      const angleDeg = normalizeAngleDeg((Math.atan2(last[1] - first[1], last[0] - first[0]) * 180) / Math.PI);
      return {
        kind: "line",
        frame: {
          x: Math.round(cx - endDist / 2),
          y: Math.round(cy - 6),
          w: Math.max(1, Math.round(endDist)),
          h: 12,
          rotation: angleDeg,
        },
      };
    }
  }

  // 2. 닫힌 도형 판정
  if (w < 24 || h < 24 || endDist > Math.max(48, diag * 0.35)) return null;
  if (pathLen > (w + h) * 2.6) return null;

  const cx = minX + w / 2;
  const cy = minY + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const frame: Frame = { x: Math.round(minX), y: Math.round(minY), w: Math.round(w), h: Math.round(h), rotation: 0 };

  let radSum = 0;
  for (const [px, py] of pts) {
    const rNorm = Math.hypot((px - cx) / rx, (py - cy) / ry);
    radSum += Math.abs(rNorm - 1);
  }
  const ellipseErr = radSum / pts.length;
  if (ellipseErr < 0.085) {
    return { kind: "ellipse", frame };
  }

  const poly = simplifyClosedPolygon(pts, cx, cy, diag);
  if (poly.length === 3) {
    return { kind: "triangle", frame };
  }
  if (poly.length === 4) {
    const cornerness =
      poly.reduce((sum, [px, py]) => sum + (Math.abs(px - cx) / rx) * (Math.abs(py - cy) / ry), 0) / 4;
    if (cornerness < 0.35) return { kind: "diamond", frame };
    if (cornerness >= 0.48) return { kind: "rect", frame };
  }
  if (ellipseErr <= 0.14) {
    return { kind: "ellipse", frame };
  }

  return null;
}

interface StrokeBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

function bboxOf(pts: Pt[]): StrokeBox {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    w: maxX - minX,
    h: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

const isHoriz = (b: StrokeBox) => b.w >= 18 && b.h <= Math.max(12, b.w * 0.28);
const isVert = (b: StrokeBox) => b.h >= 18 && b.w <= Math.max(12, b.h * 0.28);

/** 손으로 그린 획 묶음에서 분수·등호·사칙연산 기호를 LaTeX 로 추정한다 */
export function recognizeInkEquation(strokes: Pt[][]): string {
  const boxes = strokes.filter((s) => s.length >= 2).map(bboxOf);
  if (boxes.length === 0) return "";

  if (boxes.length === 1) {
    return isHoriz(boxes[0]) ? "-" : "";
  }

  if (boxes.length === 2) {
    const [a, b] = boxes;
    // 평행한 두 수평선 -> "="
    if (isHoriz(a) && isHoriz(b)) {
      const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
      const minW = Math.min(a.w, b.w);
      if (overlapX >= minW * 0.4 && Math.abs(a.cy - b.cy) >= 4 && Math.abs(a.cy - b.cy) <= Math.max(a.w, b.w) * 0.9) {
        return "=";
      }
    }
    // 가로선과 세로선 교차 -> "+"
    const hStroke = isHoriz(a) && isVert(b) ? a : isHoriz(b) && isVert(a) ? b : null;
    const vStroke = hStroke === a ? b : hStroke === b ? a : null;
    if (hStroke && vStroke) {
      const xOk = Math.min(hStroke.maxX, vStroke.maxX) >= Math.max(hStroke.minX, vStroke.minX) - 6;
      const yOk = Math.min(hStroke.maxY, vStroke.maxY) >= Math.max(hStroke.minY, vStroke.minY) - 6;
      if (xOk && yOk) return "+";
    }
    return "";
  }

  // 3개 이상 획: 긴 수평 분수선 위/아래 클러스터 -> \frac{a}{b}
  const bars = boxes
    .map((box, index) => ({ box, index }))
    .filter(({ box }) => box.w >= 40 && isHoriz(box))
    .sort((x, y) => y.box.w - x.box.w);

  for (const { box: bar, index } of bars) {
    let hasAbove = false;
    let hasBelow = false;
    for (let i = 0; i < boxes.length; i++) {
      if (i === index) continue;
      const other = boxes[i];
      if (other.cx < bar.minX - 24 || other.cx > bar.maxX + 24) continue;
      if (other.cy < bar.minY) hasAbove = true;
      else if (other.cy > bar.maxY) hasBelow = true;
    }
    if (hasAbove && hasBelow) return "\\frac{a}{b}";
  }

  return "";
}
