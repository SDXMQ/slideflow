import type { Frame, PathContent, PathNode, SubPath } from "../model.ts";

/**
 * 사용자 경로 도형 계산 (자유형·곡선·점 편집).
 * 그리는 동안은 스테이지 px 좌표로 다루고, 저장할 때 frame 기준 비율(0~1)로 바꾼다.
 */

export type Pt = [number, number];

/** 꼭짓점 (px 또는 비율 좌표, 계산은 같다) */
export type Node = PathNode;

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 점을 지나는 부드러운 곡선 (Catmull-Rom → 베지어 핸들). 끝점은 핸들 없음(열린 경로) */
export function smoothNodes(points: Pt[], closed: boolean, tension = 1 / 6): Node[] {
  const n = points.length;
  if (n < 3) return points.map(([x, y]) => ({ x, y }));
  return points.map((p, i) => {
    const first = !closed && i === 0;
    const last = !closed && i === n - 1;
    // 끝점은 이웃 하나만으로 방향을 정한다
    const a = first ? p : points[(i - 1 + n) % n];
    const b = last ? p : points[(i + 1) % n];
    const t: Pt = [(b[0] - a[0]) * tension, (b[1] - a[1]) * tension];
    const node: Node = { x: p[0], y: p[1], smooth: true };
    if (!first) node.cin = [p[0] - t[0], p[1] - t[1]];
    if (!last) node.cout = [p[0] + t[0], p[1] + t[1]];
    return node;
  });
}

/** 점 줄이기 (Ramer–Douglas–Peucker) */
export function simplify(points: Pt[], tol: number): Pt[] {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = points[s];
    const [bx, by] = points[e];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let best = -1;
    let bestD = tol;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = points[i];
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** 손으로 그린 선 → 부드러운 곡선 꼭짓점 */
export function fitStroke(points: Pt[], closed: boolean, tol = 3): Node[] {
  const pts = simplify(points, tol);
  if (closed && pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < tol * 2) pts.pop();
  return pts.length < 3 ? pts.map(([x, y]) => ({ x, y })) : smoothNodes(pts, closed);
}

/** 그린 점들 → 하위 경로 (px). closed: 첫 점에서 끝냄 */
export function draftToSubpath(kind: "freeform" | "curve" | "scribble", runs: Pt[][], closed: boolean, tol: number): SubPath | null {
  if (kind === "curve") {
    const pts = runs.map((r) => r[r.length - 1]);
    if (pts.length < 2) return null;
    return { nodes: smoothNodes(pts, closed), closed };
  }
  if (kind === "scribble") {
    const pts = runs.flat();
    if (pts.length < 2) return null;
    const nodes = fitStroke(pts, closed, tol);
    return nodes.length < 2 ? null : { nodes, closed };
  }
  // 자유형: 클릭 점은 모서리, 끈 줄기는 부드러운 곡선으로 이어 붙인다
  const nodes: Node[] = [];
  for (const r of runs) {
    if (r.length === 1) nodes.push({ x: r[0][0], y: r[0][1] });
    else {
      const fitted = fitStroke(r, false, tol);
      // 줄기의 첫 점은 앞 꼭짓점과 같은 자리 (끌기 시작한 점) 라 합친다
      const last = nodes[nodes.length - 1];
      if (last && Math.hypot(last.x - fitted[0].x, last.y - fitted[0].y) < 1) {
        const head = fitted.shift();
        if (head?.cout) last.cout = head.cout;
      }
      nodes.push(...fitted);
    }
  }
  if (nodes.length < 2) return null;
  return { nodes, closed };
}

/** 하위 경로의 구간들 (a → b, 핸들 포함). 닫힌 경로는 마지막 → 처음 구간도 */
export function segments(sp: SubPath): [Node, Node][] {
  const out: [Node, Node][] = [];
  for (let i = 0; i + 1 < sp.nodes.length; i++) out.push([sp.nodes[i], sp.nodes[i + 1]]);
  if (sp.closed && sp.nodes.length > 1) out.push([sp.nodes[sp.nodes.length - 1], sp.nodes[0]]);
  return out;
}

/** 구간의 점 (t: 0~1) */
export function segPoint(a: Node, b: Node, t: number): Pt {
  const p0: Pt = [a.x, a.y];
  const p3: Pt = [b.x, b.y];
  if (!a.cout && !b.cin) return lerp(p0, p3, t);
  const p1: Pt = a.cout ?? p0;
  const p2: Pt = b.cin ?? p3;
  const m = 1 - t;
  return [
    m * m * m * p0[0] + 3 * m * m * t * p1[0] + 3 * m * t * t * p2[0] + t * t * t * p3[0],
    m * m * m * p0[1] + 3 * m * m * t * p1[1] + 3 * m * t * t * p2[1] + t * t * t * p3[1],
  ];
}

/** 하위 경로를 꺾은선으로 편다 (곡선은 길이에 맞춰 나눈 뒤 tol 로 점을 줄인다) */
export function flattenSubpath(sp: SubPath, tol = 0.75): Pt[] {
  if (!sp.nodes.length) return [];
  const out: Pt[] = [[sp.nodes[0].x, sp.nodes[0].y]];
  for (const [a, b] of segments(sp)) {
    if (!a.cout && !b.cin) {
      out.push([b.x, b.y]);
      continue;
    }
    const c1 = a.cout ?? [a.x, a.y];
    const c2 = b.cin ?? [b.x, b.y];
    const net = dist([a.x, a.y], c1) + dist(c1, c2) + dist(c2, [b.x, b.y]);
    const n = Math.min(64, Math.max(4, Math.ceil(net / 6)));
    for (let k = 1; k <= n; k++) out.push(segPoint(a, b, k / n));
  }
  return simplify(out, tol);
}

/** 구간을 t 에서 둘로 나눈다 (de Casteljau). [앞 구간 끝 핸들, 새 점, 뒤 구간 시작 핸들] 과 바뀐 a.cout·b.cin */
export function splitSegment(a: Node, b: Node, t: number): { a: Node; mid: Node; b: Node } {
  if (!a.cout && !b.cin) {
    const [x, y] = lerp([a.x, a.y], [b.x, b.y], t);
    return { a, mid: { x, y }, b };
  }
  const p0: Pt = [a.x, a.y];
  const p1: Pt = a.cout ?? p0;
  const p3: Pt = [b.x, b.y];
  const p2: Pt = b.cin ?? p3;
  const q0 = lerp(p0, p1, t);
  const q1 = lerp(p1, p2, t);
  const q2 = lerp(p2, p3, t);
  const r0 = lerp(q0, q1, t);
  const r1 = lerp(q1, q2, t);
  const s = lerp(r0, r1, t);
  return {
    a: { ...a, cout: q0 },
    mid: { x: s[0], y: s[1], cin: r0, cout: r1, smooth: true },
    b: { ...b, cin: q2 },
  };
}

/** 경로 위 가장 가까운 점: 하위 경로·구간 번호·t·거리 */
export function nearestOnPath(c: PathContent, p: Pt): { sub: number; seg: number; t: number; d: number } | null {
  let best: { sub: number; seg: number; t: number; d: number } | null = null;
  c.subpaths.forEach((sp, si) =>
    segments(sp).forEach(([a, b], gi) => {
      const N = 24;
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        const d = dist(segPoint(a, b, t), p);
        if (!best || d < best.d) best = { sub: si, seg: gi, t, d };
      }
    }),
  );
  return best;
}

/** 경로 전체 경계 (곡선은 표본으로) */
export function pathBounds(subpaths: SubPath[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = ([x, y]: Pt) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const sp of subpaths) {
    sp.nodes.forEach((n) => add([n.x, n.y]));
    for (const [a, b] of segments(sp)) {
      if (!a.cout && !b.cin) continue;
      for (let k = 1; k < 16; k++) add(segPoint(a, b, k / 16));
    }
  }
  return { x0, y0, x1, y1 };
}

const mapNode = (n: Node, f: (p: Pt) => Pt): Node => {
  const [x, y] = f([n.x, n.y]);
  const out: Node = { x, y };
  if (n.cin) out.cin = f(n.cin);
  if (n.cout) out.cout = f(n.cout);
  if (n.smooth) out.smooth = true;
  return out;
};

export const mapSubpaths = (subs: SubPath[], f: (p: Pt) => Pt): SubPath[] =>
  subs.map((sp) => ({ closed: sp.closed, nodes: sp.nodes.map((n) => mapNode(n, f)) }));

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** px 하위 경로 → frame 과 비율 좌표 내용. 너비·높이가 0 이면 최소 1px */
export function fromStage(subs: SubPath[], evenodd = false): { frame: Frame; content: PathContent } {
  const b = pathBounds(subs);
  const w = Math.max(1, b.x1 - b.x0);
  const h = Math.max(1, b.y1 - b.y0);
  const frame: Frame = { x: Math.round(b.x0), y: Math.round(b.y0), w: Math.round(w) || 1, h: Math.round(h) || 1, rotation: 0 };
  const content: PathContent = {
    subpaths: mapSubpaths(subs, ([x, y]) => [r4((x - frame.x) / frame.w), r4((y - frame.y) / frame.h)]),
  };
  if (evenodd) content.evenodd = true;
  return { frame, content };
}

/** 비율 좌표 → w×h px (frame 원점 기준) */
export const toLocal = (c: PathContent, w: number, h: number): SubPath[] => mapSubpaths(c.subpaths, ([x, y]) => [x * w, y * h]);

/** SVG 경로 문자열 (좌표 그대로) */
export function svgD(subs: SubPath[]): string {
  const f = (v: number) => Math.round(v * 100) / 100;
  return subs
    .map((sp) => {
      if (!sp.nodes.length) return "";
      let d = `M${f(sp.nodes[0].x)} ${f(sp.nodes[0].y)}`;
      for (const [a, b] of segments(sp)) {
        if (!a.cout && !b.cin) d += ` L${f(b.x)} ${f(b.y)}`;
        else {
          const c1 = a.cout ?? [a.x, a.y];
          const c2 = b.cin ?? [b.x, b.y];
          d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(b.x)} ${f(b.y)}`;
        }
      }
      return sp.closed ? d + " Z" : d;
    })
    .join(" ");
}
