export interface MotionPathPreset {
  id: string;
  label: string;
  points: [number, number][];
  loop: boolean;
}

function sampleCircle(cx: number, cy: number, r: number, steps: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * Math.PI * 2;
    pts.push([Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r)]);
  }
  const [ox, oy] = pts[0];
  const out = pts.map(([x, y]): [number, number] => [x - ox || 0, y - oy || 0]);
  out[out.length - 1] = [0, 0];
  return out;
}

function sampleFigure8(rx: number, ry: number, steps: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    pts.push([Math.round(Math.sin(t) * rx), Math.round(Math.sin(t * 2) * ry)]);
  }
  pts[pts.length - 1] = [0, 0];
  return pts;
}

function sampleRing(w: number, h: number): [number, number][] {
  const halfH = Math.round(h / 2);
  return [
    [0, 0],
    [Math.round(w * 0.25), -halfH],
    [Math.round(w * 0.75), -halfH],
    [w, 0],
    [Math.round(w * 0.75), halfH],
    [Math.round(w * 0.25), halfH],
    [0, 0],
  ];
}

/** 이동 경로 프리셋 7종 (루프 2종 포함, 모두 [0, 0]에서 시작) */
export const MOTION_PATH_PRESETS: MotionPathPreset[] = [
  { id: "line", label: "직선", points: [[0, 0], [320, 0]], loop: false },
  { id: "arc", label: "호", points: [[0, 0], [110, -110], [240, -120], [360, 0]], loop: false },
  { id: "circle", label: "원", points: sampleCircle(0, 110, 110, 16), loop: true },
  { id: "wave", label: "물결", points: [[0, 0], [80, -70], [160, 0], [240, 70], [320, 0], [400, -70]], loop: false },
  { id: "zigzag", label: "지그재그", points: [[0, 0], [70, -80], [140, 80], [210, -80], [280, 80], [350, 0]], loop: false },
  { id: "loop8", label: "반복 (8자 루프)", points: sampleFigure8(180, 90, 24), loop: true },
  { id: "loopRing", label: "반복 (고리 루프)", points: sampleRing(320, 140), loop: true },
];

/** 이동 경로 방향을 뒤집어 마지막 지점 기준으로 새 [0, 0] 출발 경로를 만든다 */
export function reverseMotionPath(points: [number, number][]): [number, number][] {
  if (points.length < 2) return [[0, 0]];
  const [lx, ly] = points[points.length - 1];
  return points
    .slice()
    .reverse()
    .map(([x, y]) => [Math.round(x - lx) || 0, Math.round(y - ly) || 0]);
}

/** 자유 손그림 이동 경로를 적정 간격으로 단순화 */
export function simplifyFreehandPath(points: [number, number][], minDist = 14): [number, number][] {
  if (points.length === 0) return [];
  const out: [number, number][] = [[Math.round(points[0][0]), Math.round(points[0][1])]];
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const last = out[out.length - 1];
    if (Math.hypot(x - last[0], y - last[1]) >= minDist) {
      out.push([Math.round(x), Math.round(y)]);
    }
  }
  const end = points[points.length - 1];
  const last = out[out.length - 1];
  const ex = Math.round(end[0]);
  const ey = Math.round(end[1]);
  if (points.length > 1 && (ex !== last[0] || ey !== last[1])) {
    out.push([ex, ey]);
  }
  return out;
}
