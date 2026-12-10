import { createElement, useMemo, useState, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { icons, type LucideProps } from "lucide-react";
import type { SvgNode } from "../../model.ts";

/** 코어가 내보내는 태그·속성과 같은 허용 목록 (export/html.rs ICON_TAGS/ICON_ATTRS) */
const TAGS = new Set(["path", "circle", "ellipse", "line", "polyline", "polygon", "rect"]);
const ATTRS = ["d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points"];
const MAX_SHOWN = 240;

const ALL = Object.entries(icons as Record<string, ComponentType<LucideProps>>).sort(([a], [b]) => a.localeCompare(b));

/** 아이콘 컴포넌트를 SVG 도형 노드 목록으로 바꾼다 */
export function iconNodes(Icon: ComponentType<LucideProps>): SvgNode[] {
  const markup = renderToStaticMarkup(createElement(Icon));
  const svg = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
  return Array.from(svg.children)
    .filter((n) => TAGS.has(n.tagName))
    .map((n) => {
      const attrs: Record<string, string> = {};
      for (const a of ATTRS) {
        const v = n.getAttribute(a);
        if (v !== null) attrs[a] = v;
      }
      return { tag: n.tagName, attrs };
    });
}

/** 검색 가능한 아이콘 격자 */
export function IconPicker({ onPick }: { onPick: (name: string, nodes: SvgNode[]) => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const term = q.trim().toLowerCase().replace(/[\s-]/g, "");
    return term ? ALL.filter(([name]) => name.toLowerCase().includes(term)) : ALL;
  }, [q]);
  return (
    <div className="ins-icon-picker">
      <input
        className="ins-search"
        autoFocus
        placeholder="아이콘 검색 (영문, 예: heart, arrow)"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="ins-icon-grid">
        {list.slice(0, MAX_SHOWN).map(([name, Icon]) => (
          <button key={name} type="button" className="ins-icon-cell" title={name} onClick={() => onPick(name, iconNodes(Icon))}>
            <Icon size={22} strokeWidth={1.6} />
          </button>
        ))}
      </div>
      <div className="ins-hint">
        {list.length > MAX_SHOWN ? `${list.length}개 중 ${MAX_SHOWN}개 표시 — 검색어로 좁혀 보세요` : `${list.length}개`}
      </div>
    </div>
  );
}
