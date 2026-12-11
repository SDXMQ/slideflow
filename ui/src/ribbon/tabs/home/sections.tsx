import { ChevronsDownUp, ChevronsUpDown, Group, Pencil, SquareSplitVertical, X } from "lucide-react";
import { addSection, collapseAll, expandAll, removeAllSections, removeSection, sectionOf, useSections } from "../../../editor/sections.ts";
import { useEditor } from "../../../editor/store.ts";
import { MenuItem, MenuSeparator, RibbonDropdown } from "../../components.tsx";

/** 홈 탭 → 슬라이드 → 구역: 구역 추가·이름 바꾸기·제거, 모두 축소/확장 */
export function SectionMenu() {
  const current = useEditor((s) => {
    const i = s.doc?.slides.findIndex((x) => x.id === s.currentSlideId) ?? -1;
    return sectionOf(s.doc, i)?.section ?? null;
  });
  const has = useEditor((s) => !!s.doc?.sections?.length);
  const master = useEditor((s) => s.view === "master");
  return (
    <RibbonDropdown icon={Group} label="구역" disabled={master} title="슬라이드를 구역으로 묶어 정리합니다">
      {(close) => (
        <>
          <MenuItem icon={SquareSplitVertical} label="구역 추가" onClick={() => (close(), void addSection())} />
          <MenuItem icon={Pencil} label="구역 이름 바꾸기" disabled={!current} onClick={() => (close(), current && useSections.getState().setRenaming(current.id))} />
          <MenuItem icon={X} label="구역 제거" disabled={!current} onClick={() => (close(), current && void removeSection(current.id))} />
          <MenuItem label="모든 구역 제거" disabled={!has} onClick={() => (close(), void removeAllSections())} />
          <MenuSeparator />
          <MenuItem icon={ChevronsDownUp} label="모두 축소" disabled={!has} onClick={() => (close(), collapseAll())} />
          <MenuItem icon={ChevronsUpDown} label="모두 확장" disabled={!has} onClick={() => (close(), expandAll())} />
        </>
      )}
    </RibbonDropdown>
  );
}
