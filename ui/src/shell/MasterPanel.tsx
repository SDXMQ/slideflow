import { useState } from "react";
import { Copy, PencilLine, Plus, Trash2 } from "lucide-react";
import { clone, type Slide } from "../model.ts";
import { editor, useEditor } from "../editor/store.ts";
import { ContextMenu, type ContextMenuState } from "./ContextMenu.tsx";
import { SlideThumb } from "./SlideThumb.tsx";

const MASTER_W = 168;
const LAYOUT_W = 140;

/** 새 레이아웃 (마스터 다음 맨 뒤). `from` 이 있으면 복제 */
export async function insertLayout(from?: Slide) {
  const s = editor();
  const layouts = s.doc?.layouts ?? [];
  if (!layouts.length) return;
  const layout: Slide = from ? clone(from) : { ...clone(layouts[0]), elements: [], background: undefined };
  layout.id = "";
  layout.name = from ? `${from.name ?? "레이아웃"} 복사본` : "사용자 지정 레이아웃";
  layout.elements.forEach((e) => (e.id = ""));
  layout.groups = [];
  const before = new Set(layouts.map((l) => l.id));
  if (!(await s.apply({ type: "insertLayout", layout }))) return;
  const added = editor().doc?.layouts?.find((l) => !before.has(l.id));
  if (added) editor().selectSlide(added.id);
}

export function renameLayout(l: Slide) {
  const name = window.prompt("레이아웃 이름", l.name ?? "");
  if (name !== null && name.trim()) void editor().apply({ type: "renameLayout", layoutId: l.id, name });
}

/** 마스터 보기 왼쪽: 슬라이드 마스터와 그 아래 레이아웃 썸네일 */
export function MasterPanel() {
  const doc = useEditor((s) => s.doc);
  const html = useEditor((s) => s.slideHtml);
  const current = useEditor((s) => s.currentSlideId);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  if (!doc) return <aside className="slide-panel" />;
  const layouts = doc.layouts ?? [];
  const size = doc.meta.size;
  const used = (id: string) => doc.slides.filter((s) => s.layout === id).length;

  return (
    <aside className="slide-panel master-panel" tabIndex={0} data-shortcut-scope="slides">
      {layouts.map((l, i) => {
        const n = used(l.id);
        const title =
          i === 0 ? "슬라이드 마스터: 모든 레이아웃에 깔립니다" : `${l.name ?? "레이아웃"}: ${n ? `슬라이드 ${n}장에서 사용` : "사용하는 슬라이드 없음"}`;
        return (
          <div
            key={l.id}
            className={`thumb-row${i === 0 ? " is-master" : " is-layout"}`}
            title={title}
            onClick={() => editor().selectSlide(l.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              editor().selectSlide(l.id);
              setMenu({
                x: e.clientX,
                y: e.clientY,
                items: [
                  { label: "레이아웃 삽입", icon: Plus, onClick: () => insertLayout() },
                  { label: "레이아웃 복제", icon: Copy, onClick: () => insertLayout(l), disabled: i === 0 },
                  { label: "이름 바꾸기", icon: PencilLine, onClick: () => renameLayout(l), disabled: i === 0 },
                  { label: "레이아웃 삭제", icon: Trash2, onClick: () => editor().apply({ type: "deleteLayout", layoutId: l.id }), disabled: i === 0 },
                ],
              });
            }}
          >
            <span className="thumb-num">{i === 0 ? "" : i}</span>
            <div className={`thumb${l.id === current ? " is-current" : ""}`}>
              <SlideThumb html={html[l.id] ?? ""} width={i === 0 ? MASTER_W : LAYOUT_W} stageW={size.width} stageH={size.height} />
              <span className="master-name">{l.name ?? (i === 0 ? "슬라이드 마스터" : "레이아웃")}</span>
            </div>
          </div>
        );
      })}
      <button type="button" className="thumb-add" onClick={() => insertLayout()} title="레이아웃 삽입">
        <Plus size={16} /> 레이아웃 삽입
      </button>
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </aside>
  );
}
