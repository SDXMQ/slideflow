import type { PathTool } from "../../editor/insert.ts";
import type { ShapeKind } from "../../model.ts";
import { SHAPE_GROUPS, useShapeCatalog, type ShapePart } from "../../shapes/catalog.ts";
import { MenuHeader } from "../components.tsx";

/** 갤러리용 도형 미리보기 (코어가 40×40 으로 그린 윤곽) */
export function ShapePreview({ parts, name, size = 24 }: { parts: ShapePart[] | undefined; name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-2 -2 44 44" className="ins-shape-preview" aria-label={name}>
      {parts?.map((p, i) => (
        <path key={i} d={p.d} className={`is-${p.k}`} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

/** "선" 분류 끝에 붙는 자유형 도구 (40×40 미리보기 경로) */
const PATH_TOOLS: [PathTool, string, string][] = [
  ["curve", "곡선", "M4 32 C 10 4, 20 4, 22 20 S 34 36, 37 8"],
  ["freeform", "자유형: 도형", "M5 34 L12 8 L22 18 C 28 6, 36 10, 35 20 L30 34 Z"],
  ["scribble", "자유형: 낙서", "M4 26 C 8 10, 14 10, 15 22 S 22 34, 25 20 S 30 4, 36 14"],
];

/**
 * 분류별 도형 갤러리. 리본 도형 메뉴와 "도형 모양 변경" 이 같이 쓴다.
 * onPickPath 가 있으면 "선" 분류에 곡선·자유형 그리기 도구도 보인다.
 */
export function ShapeGallery({
  onPick,
  current,
  onPickPath,
  currentPath,
}: {
  onPick: (kind: ShapeKind) => void;
  current?: ShapeKind;
  onPickPath?: (kind: PathTool) => void;
  currentPath?: PathTool | null;
}) {
  const catalog = useShapeCatalog();
  return (
    <div className="ins-shape-menu">
      {SHAPE_GROUPS.map((g) => (
        <div key={g.name}>
          <MenuHeader>{g.name}</MenuHeader>
          <div className="ins-shape-grid">
            {g.kinds.map(([kind, name]) => (
              <button key={kind} type="button" className={`ins-shape-cell${kind === current ? " is-current" : ""}`} title={name} onClick={() => onPick(kind)}>
                <ShapePreview parts={catalog?.get(kind)} name={name} />
              </button>
            ))}
            {onPickPath &&
              g.name === "선" &&
              PATH_TOOLS.map(([kind, name, d]) => (
                <button key={kind} type="button" className={`ins-shape-cell${kind === currentPath ? " is-current" : ""}`} title={name} onClick={() => onPickPath(kind)}>
                  <svg width={24} height={24} viewBox="-2 -2 44 44" className="ins-shape-preview" aria-label={name}>
                    <path d={d} className="is-line" vectorEffect="non-scaling-stroke" />
                  </svg>
                </button>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}
