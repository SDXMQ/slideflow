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

/**
 * 분류별 도형 갤러리. 리본 도형 메뉴와 "도형 모양 변경" 이 같이 쓴다.
 */
export function ShapeGallery({ onPick, current }: { onPick: (kind: ShapeKind) => void; current?: ShapeKind }) {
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
          </div>
        </div>
      ))}
    </div>
  );
}
