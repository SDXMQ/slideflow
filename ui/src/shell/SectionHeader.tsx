import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  collapseAll,
  expandAll,
  moveSection,
  removeAllSections,
  removeSection,
  removeSectionAndSlides,
  renameSection,
  sectionRanges,
  useSections,
  type SectionRange,
} from "../editor/sections.ts";
import { editor, useEditor } from "../editor/store.ts";
import type { ContextMenuItem, ContextMenuState } from "./ContextMenu.tsx";
import "./sections.css";

/** 구역 머리글의 오른쪽 클릭 메뉴 */
export function sectionMenuItems(r: SectionRange): ContextMenuItem[] {
  const doc = editor().doc;
  const ranges = sectionRanges(doc);
  const i = ranges.findIndex((x) => x.section.id === r.section.id);
  const all = doc?.slides.length ?? 0;
  return [
    { label: "구역 이름 바꾸기", icon: Pencil, onClick: () => useSections.getState().setRenaming(r.section.id) },
    { label: "구역 제거", icon: X, onClick: () => void removeSection(r.section.id) },
    {
      label: "구역 및 슬라이드 제거",
      icon: Trash2,
      hint: `${r.end - r.start}장`,
      disabled: r.end - r.start >= all,
      onClick: () => void removeSectionAndSlides(r.section.id),
    },
    { label: "모든 구역 제거", onClick: () => void removeAllSections() },
    { label: "", separator: true },
    { label: "구역 위로 이동", icon: ArrowUp, disabled: i <= 0, onClick: () => void moveSection(r.section.id, -1) },
    { label: "구역 아래로 이동", icon: ArrowDown, disabled: i < 0 || i >= ranges.length - 1, onClick: () => void moveSection(r.section.id, 1) },
    { label: "", separator: true },
    { label: "모두 축소", icon: ChevronsDownUp, onClick: collapseAll },
    { label: "모두 확장", icon: ChevronsUpDown, onClick: expandAll },
  ];
}

/** 슬라이드 목록·여러 슬라이드 보기의 구역 머리글: 접기, 두 번 클릭해 이름 바꾸기, 오른쪽 클릭 메뉴 */
export function SectionHeader({ range, onMenu, variant }: { range: SectionRange; onMenu: (m: ContextMenuState) => void; variant: "panel" | "sorter" }) {
  const { section } = range;
  const collapsed = useSections((s) => s.collapsed.has(section.id));
  const renaming = useSections((s) => s.renaming === section.id);
  const containsCurrent = useEditor((s) => {
    const i = s.doc?.slides.findIndex((x) => x.id === s.currentSlideId) ?? -1;
    return i >= range.start && i < range.end;
  });
  const count = range.end - range.start;

  return (
    <div
      className={`section-head is-${variant}${collapsed && containsCurrent ? " is-current" : ""}`}
      onClick={() => {
        const first = editor().doc?.slides[range.start];
        if (first && !containsCurrent) editor().selectSlide(first.id);
      }}
      onDoubleClick={() => useSections.getState().setRenaming(section.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu({ x: e.clientX, y: e.clientY, items: sectionMenuItems(range) });
      }}
      title={`${section.name} (슬라이드 ${count}장)`}
    >
      <button
        type="button"
        className="section-caret"
        aria-label={collapsed ? "구역 펼치기" : "구역 접기"}
        aria-expanded={!collapsed}
        onClick={(e) => {
          e.stopPropagation();
          useSections.getState().toggle(section.id);
        }}
      >
        {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      </button>
      {renaming ? <RenameInput id={section.id} name={section.name} /> : <span className="section-name">{section.name}</span>}
      <span className="section-count">({count})</span>
    </div>
  );
}

function RenameInput({ id, name }: { id: string; name: string }) {
  const [value, setValue] = useState(name);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    useSections.getState().setRenaming(null);
    if (save) void renameSection(id, value);
  };
  return (
    <input
      ref={ref}
      className="section-rename"
      value={value}
      maxLength={200}
      aria-label="구역 이름"
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      onBlur={() => finish(true)}
    />
  );
}
