import { create } from "zustand";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Clipboard,
  Copy,
  Crop,
  EyeOff,
  Grid3x3,
  Group,
  LayoutTemplate,
  Link,
  ListOrdered,
  Lock,
  LockOpen,
  Network,
  PaintBucket,
  Pilcrow,
  Plus,
  Ruler,
  RotateCcw,
  Scissors,
  Shapes,
  SlidersHorizontal,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
  Type,
  Ungroup,
  Combine,
  Spline,
} from "lucide-react";
import {
  addSlide,
  copySelection,
  cutSelection,
  deleteSelection,
  deleteSlides,
  duplicateSlide,
  groupSelection,
  paste,
  selectionHasGroup,
  ungroupSelection,
} from "../editor/actions.ts";
import { applyLayout, layoutChoices } from "../editor/layouts.ts";
import { currentRange, editTable, useTableEdit } from "../editor/objects.ts";
import { convertTextToDiagram, DIAGRAM_LAYOUTS } from "../editor/objects.ts";
import { setPictureMask, useCrop } from "../editor/picture.ts";
import { canEditPoints, canMerge, MERGE_OPS, mergeSelection, usePointEdit } from "../editor/pointEdit.ts";
import { editor, selectedElements } from "../editor/store.ts";
import { anchorsIn, mergeCells, splitCell } from "../editor/tableSpans.ts";
import type { Element, Id } from "../model.ts";
import { reorder } from "../ribbon/tabs/home/arrange.tsx";
import { addAnimItem } from "../animation/menu.ts";
import type { ContextMenuItem, ContextMenuState } from "../shell/ContextMenu.tsx";

/** 우클릭 메뉴에서 여는 대화 상자 */
export type CanvasDialog = "paragraph" | "link" | null;

interface CanvasMenuState {
  menu: ContextMenuState | null;
  dialog: CanvasDialog;
  open: (menu: ContextMenuState) => void;
  close: () => void;
  setDialog: (d: CanvasDialog) => void;
}

/** 캔버스 우클릭 메뉴 (캔버스 레이어에서도 열 수 있게 공용 상태로 둔다) */
export const useCanvasMenu = create<CanvasMenuState>()((set) => ({
  menu: null,
  dialog: null,
  open: (menu) => set({ menu }),
  close: () => set({ menu: null }),
  setDialog: (dialog) => set({ dialog }),
}));

const sep: ContextMenuItem = { label: "", separator: true };

/** 도형에 맞춰 자르기 하위 메뉴에 둘 자주 쓰는 도형 (전체 목록은 그림 서식 탭) */
const MASKS: [string, string][] = [
  ["ellipse", "타원"],
  ["roundRect", "둥근 사각형"],
  ["triangle", "삼각형"],
  ["diamond", "마름모"],
  ["hexagon", "육각형"],
  ["heart", "하트"],
  ["star5", "꼭짓점 5개 별"],
  ["cloud", "구름"],
];

/** 선택한 요소를 모두 잠그거나 모두 푼다 (하나라도 풀려 있으면 잠근다) */
export async function toggleLock(els: Element[] = selectedElements()) {
  if (!els.length) return;
  const locked = !els.every((e) => e.locked);
  const commands = els.filter((e) => !!e.locked !== locked).map((e) => ({ type: "setLocked" as const, elementId: e.id, locked }));
  if (commands.length === 1) await editor().apply(commands[0]);
  else if (commands.length) await editor().apply({ type: "batch", commands });
}

/** 표 편집 중 고른 칸을 하나로 합친다 */
export function mergeTableRange(id: Id) {
  return editTable((x) => {
    const rect = currentRange(x);
    if (mergeCells(x, rect)) useTableEdit.getState().setCell([rect.r0, rect.c0]);
  }, id);
}

/** 현재 칸을 가로로 2칸 나눈다 (병합된 칸이면 병합 전 칸 수대로) */
export function splitTableCell(id: Id) {
  return editTable((x) => {
    const rect = currentRange(x);
    const cell = x.rows[rect.r0]?.cells[rect.c0];
    if (!cell) return;
    const cs = cell.colSpan ?? 1;
    const rs = cell.rowSpan ?? 1;
    const merged = cs > 1 || rs > 1;
    splitCell(x, [rect.r0, rect.c0], merged ? cs : 2, merged ? rs : 1);
  }, id);
}

/** 표 칸 위의 우클릭 메뉴 (표 편집 중) */
export function tableCellMenu(el: Element): ContextMenuItem[] {
  if (el.content.type !== "table") return [];
  const t = el.content;
  const multi = anchorsIn(t, currentRange(t)).length > 1;
  return [
    { label: "잘라내기", icon: Scissors, hint: "Ctrl+X", onClick: cutSelection },
    { label: "복사", icon: Copy, hint: "Ctrl+C", onClick: copySelection },
    sep,
    { label: "셀 병합", icon: TableCellsMerge, onClick: () => void mergeTableRange(el.id), disabled: !multi },
    { label: "셀 분할", icon: TableCellsSplit, onClick: () => void splitTableCell(el.id), disabled: multi },
    sep,
    { label: "표 서식", icon: SlidersHorizontal, onClick: () => editor().setActiveTab("table") },
  ];
}

/** 개체 위 우클릭 메뉴 */
export function objectMenu(el: Element): ContextMenuItem[] {
  const s = editor();
  const sel = selectedElements();
  const n = sel.length;
  const allLocked = n > 0 && sel.every((e) => e.locked);
  const kind = n === 1 ? el.content.type : null;
  const items: ContextMenuItem[] = [
    { label: "잘라내기", icon: Scissors, hint: "Ctrl+X", onClick: cutSelection },
    { label: "복사", icon: Copy, hint: "Ctrl+C", onClick: copySelection },
    { label: "붙여넣기", icon: Clipboard, hint: "Ctrl+V", onClick: () => paste(), disabled: !s.clipboard.length },
    { label: "삭제", icon: Trash2, hint: "Del", onClick: deleteSelection },
  ];
  if (kind === "text") {
    const { setDialog } = useCanvasMenu.getState();
    items.push(
      sep,
      { label: "텍스트 편집", icon: Type, onClick: () => editor().setEditingText(el.id), disabled: !!el.locked },
      { label: "글꼴...", icon: Type, onClick: () => editor().setActiveTab("home") },
      { label: "단락...", icon: Pilcrow, onClick: () => setDialog("paragraph") },
      { label: "링크...", icon: Link, hint: "Ctrl+K", onClick: () => setDialog("link") },
      {
        label: "다이어그램으로 변환",
        icon: Network,
        disabled: !!el.locked,
        children: DIAGRAM_LAYOUTS.map((l): ContextMenuItem => ({ label: l.name, onClick: () => void convertTextToDiagram(el, l.layout) })),
      },
    );
  }
  if (el.content.type === "image" && n === 1) {
    const mask = el.content.mask;
    items.push(
      sep,
      { label: "그림 자르기", icon: Crop, onClick: () => useCrop.getState().start(el.id), disabled: !!el.locked },
      {
        label: "도형에 맞춰 자르기",
        icon: Shapes,
        disabled: !!el.locked,
        children: [
          { label: "도형 없음", onClick: () => void setPictureMask(null), checked: mask === undefined },
          sep,
          ...MASKS.map(([k, name]): ContextMenuItem => ({ label: name, onClick: () => void setPictureMask(k), checked: mask === k })),
        ],
      },
    );
  }
  if ((kind === "shape" || kind === "path") && canEditPoints(el)) {
    items.push(sep, { label: "점 편집", icon: Spline, onClick: () => void usePointEdit.getState().start(el.id) });
  }
  if (n >= 2 && sel.every((e) => e.content.type === "shape" || e.content.type === "path")) {
    items.push(sep, {
      label: "도형 병합",
      icon: Combine,
      disabled: !canMerge(sel),
      children: MERGE_OPS.map(([op, name]): ContextMenuItem => ({ label: name, onClick: () => void mergeSelection(op) })),
    });
  }
  if (kind === "table") {
    items.push(sep, { label: "표 서식", icon: SlidersHorizontal, onClick: () => editor().setActiveTab("table") });
  }
  items.push(
    sep,
    { label: "그룹", icon: Group, hint: "Ctrl+G", onClick: groupSelection, disabled: n < 2 },
    { label: "그룹 해제", icon: Ungroup, hint: "Ctrl+Shift+G", onClick: ungroupSelection, disabled: !selectionHasGroup() },
    { label: "맨 앞으로 가져오기", icon: ArrowUpToLine, onClick: () => reorder("front") },
    { label: "맨 뒤로 보내기", icon: ArrowDownToLine, onClick: () => reorder("back") },
    sep,
    { label: allLocked ? "잠금 해제" : "잠금", icon: allLocked ? LockOpen : Lock, onClick: () => void toggleLock(sel) },
    {
      label: "개체 숨기기",
      icon: EyeOff,
      onClick: () => {
        const commands = sel.filter((e) => !e.hidden).map((e) => ({ type: "setElementHidden" as const, elementId: e.id, hidden: true }));
        editor().setSelection([]);
        if (commands.length === 1) void editor().apply(commands[0]);
        else if (commands.length) void editor().apply({ type: "batch", commands });
      },
    },
    sep,
    addAnimItem(sel.map((e) => e.id)),
    { label: "애니메이션 창", icon: ListOrdered, onClick: () => editor().rightPane !== "animation" && editor().toggleRightPane("animation") },
    sep,
    { label: "개체 서식", icon: SlidersHorizontal, onClick: () => editor().rightPane !== "format" && editor().toggleRightPane("format") },
  );
  return items;
}

/** 슬라이드 빈 곳 우클릭 메뉴 */
export function slideMenu(): ContextMenuItem[] {
  const s = editor();
  const doc = s.doc;
  const slide = doc?.slides.find((x) => x.id === s.currentSlideId);
  if (!doc || !slide) return [];
  const layouts = layoutChoices(doc);
  return [
    { label: "붙여넣기", icon: Clipboard, hint: "Ctrl+V", onClick: () => paste(), disabled: !s.clipboard.length },
    sep,
    { label: "새 슬라이드", icon: Plus, onClick: () => void addSlide() },
    { label: "슬라이드 복제", icon: Copy, onClick: () => void duplicateSlide(slide.id) },
    { label: "슬라이드 삭제", icon: Trash2, onClick: () => void deleteSlides([slide.id]), disabled: doc.slides.length <= 1 },
    {
      label: "슬라이드 숨기기",
      icon: EyeOff,
      checked: !!slide.hidden,
      onClick: () => editor().apply({ type: "setSlideHidden", slideId: slide.id, hidden: !slide.hidden }),
    },
    sep,
    {
      label: "레이아웃",
      icon: LayoutTemplate,
      children: layouts.map((l): ContextMenuItem => ({ label: l.name, checked: slide.layout === l.id, onClick: () => void applyLayout(l.id) })),
    },
    { label: "슬라이드 원래대로", icon: RotateCcw, onClick: () => void applyLayout(slide.layout ?? layouts[0]?.id ?? ""), disabled: !layouts.length },
    sep,
    { label: "눈금자", icon: Ruler, checked: s.showRuler, onClick: () => editor().toggle("showRuler") },
    { label: "눈금선", icon: Grid3x3, checked: s.showGrid, onClick: () => editor().toggle("showGrid") },
    { label: "안내선", icon: Grid3x3, checked: s.showGuides, onClick: () => editor().toggle("showGuides") },
    sep,
    { label: "배경 서식", icon: PaintBucket, onClick: () => editor().rightPane !== "background" && editor().toggleRightPane("background") },
  ];
}
