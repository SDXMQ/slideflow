import { useState } from "react";
import { Copy, EyeOff, Link2, Plus, SquareSplitVertical, Trash2 } from "lucide-react";
import { addSlide, deleteSlides, duplicateSlide, moveSlide } from "../editor/actions.ts";
import { addSection, isHiddenByCollapse, sectionRanges, useSections } from "../editor/sections.ts";
import { editor, useEditor } from "../editor/store.ts";
import { SectionHeader } from "./SectionHeader.tsx";
import { ContextMenu, type ContextMenuState } from "./ContextMenu.tsx";
import { SlideThumb } from "./SlideThumb.tsx";
import { MemoBadge } from "../panes/memos.tsx";

const THUMB_W = 168;

async function copySlideLink(slideId: string) {
  const hash = `#slide-${slideId}`;
  try {
    await navigator.clipboard.writeText(hash);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = hash;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/** 왼쪽 슬라이드 썸네일 목록: 선택, 드래그로 순서 변경, 추가/복제/삭제 */
export function SlidePanel() {
  const doc = useEditor((s) => s.doc);
  const html = useEditor((s) => s.slideHtml);
  const current = useEditor((s) => s.currentSlideId);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const collapsed = useSections((s) => s.collapsed);

  if (!doc) return <aside className="slide-panel" />;
  const sections = sectionRanges(doc);
  const size = doc.meta.size;

  const onKey = (e: React.KeyboardEvent) => {
    const idx = doc.slides.findIndex((s) => s.id === current);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = doc.slides[Math.min(doc.slides.length - 1, Math.max(0, idx + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) editor().selectSlide(next.id);
    } else if ((e.key === "Delete" || e.key === "Backspace") && current) {
      e.preventDefault();
      e.stopPropagation();
      deleteSlides([current]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      addSlide();
    }
  };

  return (
    <aside className="slide-panel" tabIndex={0} onKeyDown={onKey} data-shortcut-scope="slides">
      {doc.slides.map((s, i) => [
        sections
          .filter((r) => r.start === i)
          .map((r) => <SectionHeader key={`sec-${r.section.id}`} range={r} variant="panel" onMenu={setMenu} />),
        isHiddenByCollapse(doc, i, collapsed) ? null : (
        <div
          key={s.id}
          className={`thumb-row${s.hidden ? " sf-thumb-hidden" : ""}${dropIndex === i ? " drop-before" : ""}${dropIndex === i + 1 && i === doc.slides.length - 1 ? " drop-after" : ""}`}
          draggable
          onDragStart={(e) => {
            setDragId(s.id);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => {
            if (!dragId) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            setDropIndex(e.clientY < r.top + r.height / 2 ? i : i + 1);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDropIndex(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragId && dropIndex !== null) {
              const from = doc.slides.findIndex((x) => x.id === dragId);
              const to = dropIndex > from ? dropIndex - 1 : dropIndex;
              if (to !== from) moveSlide(dragId, to);
            }
            setDragId(null);
            setDropIndex(null);
          }}
          onClick={() => editor().selectSlide(s.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            editor().selectSlide(s.id);
            setMenu({
              x: e.clientX,
              y: e.clientY,
              items: [
                { label: "새 슬라이드", icon: Plus, onClick: () => addSlide() },
                { label: "슬라이드 복제", icon: Copy, onClick: () => duplicateSlide(s.id) },
                { label: "슬라이드 삭제", icon: Trash2, onClick: () => deleteSlides([s.id]), disabled: doc.slides.length <= 1 },
                { label: "구역 추가", icon: SquareSplitVertical, onClick: () => void addSection(s.id) },
                {
                  label: s.hidden ? "슬라이드 숨기기 해제" : "슬라이드 숨기기",
                  icon: EyeOff,
                  onClick: () => editor().apply({ type: "setSlideHidden", slideId: s.id, hidden: !s.hidden }),
                },
                { separator: true, label: "" },
                {
                  label: "이 슬라이드에 연결",
                  icon: Link2,
                  hint: `#slide-${s.id}`,
                  onClick: () => void copySlideLink(s.id),
                },
              ],
            });
          }}
        >
          <span className="thumb-num">
            {i + 1}
            <MemoBadge slideId={s.id} />
          </span>
          <div className={`thumb${s.id === current ? " is-current" : ""}`}>
            <SlideThumb html={html[s.id] ?? ""} width={THUMB_W} stageW={size.width} stageH={size.height} />
          </div>
        </div>
        ),
      ])}
      <button type="button" className="thumb-add" onClick={() => addSlide()} title="새 슬라이드">
        <Plus size={16} /> 새 슬라이드
      </button>
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </aside>
  );
}
