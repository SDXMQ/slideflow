import type { ShapeKind } from "../../model.ts";

/**
 * 도형 갤러리 목록과 미리보기. 윤곽은 코어 export/html.rs 의 shape_unit_path 와 같은 모양(단위 좌표 0~1).
 */
export interface ShapeDef {
  kind: ShapeKind;
  name: string;
  group: "기본 도형" | "화살표" | "설명선 및 기타";
  /** 미리보기 SVG (viewBox 0 0 1 1) */
  d?: string;
}

const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${x} ${y}`).join(" L")} Z`;

const star = (() => {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.5 : 0.2;
    const a = ((-90 + 36 * i) * Math.PI) / 180;
    pts.push([0.5 + r * Math.cos(a), (0.5 + r * Math.sin(a)) / 0.9045]);
  }
  return poly(pts);
})();

export const SHAPES: ShapeDef[] = [
  { kind: "rect", name: "사각형", group: "기본 도형", d: poly([[0, 0], [1, 0], [1, 1], [0, 1]]) },
  { kind: "roundRect", name: "둥근 사각형", group: "기본 도형", d: "M0.16 0 L0.84 0 Q1 0 1 0.16 L1 0.84 Q1 1 0.84 1 L0.16 1 Q0 1 0 0.84 L0 0.16 Q0 0 0.16 0 Z" },
  { kind: "ellipse", name: "타원", group: "기본 도형", d: "M0 0.5 A0.5 0.5 0 1 0 1 0.5 A0.5 0.5 0 1 0 0 0.5 Z" },
  { kind: "triangle", name: "삼각형", group: "기본 도형", d: poly([[0.5, 0], [1, 1], [0, 1]]) },
  { kind: "rightTriangle", name: "직각 삼각형", group: "기본 도형", d: poly([[0, 0], [1, 1], [0, 1]]) },
  { kind: "diamond", name: "다이아몬드", group: "기본 도형", d: poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]) },
  { kind: "parallelogram", name: "평행사변형", group: "기본 도형", d: poly([[0.25, 0], [1, 0], [0.75, 1], [0, 1]]) },
  { kind: "trapezoid", name: "사다리꼴", group: "기본 도형", d: poly([[0.2, 0], [0.8, 0], [1, 1], [0, 1]]) },
  { kind: "pentagon", name: "오각형", group: "기본 도형", d: poly([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]]) },
  { kind: "hexagon", name: "육각형", group: "기본 도형", d: poly([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]) },
  {
    kind: "octagon",
    name: "팔각형",
    group: "기본 도형",
    d: poly([[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]]),
  },
  { kind: "star5", name: "별", group: "기본 도형", d: star },
  {
    kind: "plus",
    name: "더하기",
    group: "기본 도형",
    d: poly([[0.35, 0], [0.65, 0], [0.65, 0.35], [1, 0.35], [1, 0.65], [0.65, 0.65], [0.65, 1], [0.35, 1], [0.35, 0.65], [0, 0.65], [0, 0.35], [0.35, 0.35]]),
  },
  {
    kind: "heart",
    name: "하트",
    group: "기본 도형",
    d: "M0.5 0.22 C0.5 0.1 0.38 0 0.24 0 C0.1 0 0 0.12 0 0.28 C0 0.55 0.3 0.75 0.5 1 C0.7 0.75 1 0.55 1 0.28 C1 0.12 0.9 0 0.76 0 C0.62 0 0.5 0.1 0.5 0.22 Z",
  },
  { kind: "line", name: "선", group: "기본 도형" },
  { kind: "arrowRight", name: "오른쪽 화살표", group: "화살표", d: poly([[0, 0.25], [0.6, 0.25], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.75], [0, 0.75]]) },
  { kind: "arrowLeft", name: "왼쪽 화살표", group: "화살표", d: poly([[1, 0.25], [0.4, 0.25], [0.4, 0], [0, 0.5], [0.4, 1], [0.4, 0.75], [1, 0.75]]) },
  { kind: "arrowUp", name: "위쪽 화살표", group: "화살표", d: poly([[0.25, 1], [0.25, 0.4], [0, 0.4], [0.5, 0], [1, 0.4], [0.75, 0.4], [0.75, 1]]) },
  { kind: "arrowDown", name: "아래쪽 화살표", group: "화살표", d: poly([[0.25, 0], [0.25, 0.6], [0, 0.6], [0.5, 1], [1, 0.6], [0.75, 0.6], [0.75, 0]]) },
  { kind: "chevron", name: "갈매기형", group: "화살표", d: poly([[0, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0, 1], [0.25, 0.5]]) },
  {
    kind: "speechBubble",
    name: "말풍선",
    group: "설명선 및 기타",
    d: "M0.08 0 L0.92 0 Q1 0 1 0.1 L1 0.7 Q1 0.8 0.92 0.8 L0.42 0.8 L0.2 1 L0.26 0.8 L0.08 0.8 Q0 0.8 0 0.7 L0 0.1 Q0 0 0.08 0 Z",
  },
];

/** 갤러리용 도형 미리보기 */
export function ShapePreview({ shape, size = 22 }: { shape: ShapeDef; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-0.05 -0.05 1.1 1.1" className="ins-shape-preview" aria-label={shape.name}>
      {shape.d ? (
        <path d={shape.d} vectorEffect="non-scaling-stroke" />
      ) : (
        <line x1="0" y1="1" x2="1" y2="0" vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}
