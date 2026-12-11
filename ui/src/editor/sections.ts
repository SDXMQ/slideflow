import { create } from "zustand";
import type { Command, Id, Presentation, Section } from "../model.ts";
import { editor } from "./store.ts";

/**
 * 구역: 슬라이드를 이름 붙은 묶음으로 나눈다 (홈 탭 → 구역, 슬라이드 목록 머리글).
 * 문서에는 `sections` (이름과 시작 슬라이드)만 저장하고, 접힘 상태는 편집 화면에만 둔다.
 */

export interface SectionRange {
  section: Section;
  /** 시작 슬라이드 위치 (포함) */
  start: number;
  /** 끝 위치 (포함하지 않음) */
  end: number;
}

/** 슬라이드 순서대로 정리한 구역 범위. 시작 슬라이드가 없는 구역은 뺀다 */
export function sectionRanges(doc: Presentation | null | undefined): SectionRange[] {
  if (!doc?.sections?.length) return [];
  const index = new Map(doc.slides.map((s, i) => [s.id, i]));
  const live = doc.sections
    .map((section) => ({ section, start: index.get(section.first) ?? -1 }))
    .filter((r) => r.start >= 0)
    .sort((a, b) => a.start - b.start);
  return live.map((r, i) => ({ ...r, end: live[i + 1]?.start ?? doc.slides.length }));
}

/** 이 슬라이드가 시작하는 구역 */
export function sectionStartingAt(doc: Presentation | null | undefined, slideIndex: number): SectionRange | undefined {
  return sectionRanges(doc).find((r) => r.start === slideIndex);
}

/** 이 슬라이드가 속한 구역 */
export function sectionOf(doc: Presentation | null | undefined, slideIndex: number): SectionRange | undefined {
  return sectionRanges(doc).find((r) => slideIndex >= r.start && slideIndex < r.end);
}

interface SectionUi {
  collapsed: Set<Id>;
  /** 이름 입력란을 연 구역 */
  renaming: Id | null;
  toggle: (id: Id) => void;
  setCollapsed: (ids: Id[]) => void;
  setRenaming: (id: Id | null) => void;
}

export const useSections = create<SectionUi>()((set) => ({
  collapsed: new Set(),
  renaming: null,
  toggle: (id) =>
    set((s) => {
      const collapsed = new Set(s.collapsed);
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      return { collapsed };
    }),
  setCollapsed: (ids) => set({ collapsed: new Set(ids) }),
  setRenaming: (renaming) => set({ renaming }),
}));

/** 접힌 구역 안의 슬라이드인가 (구역의 첫 슬라이드 머리글은 보인다) */
export function isHiddenByCollapse(doc: Presentation | null | undefined, slideIndex: number, collapsed: Set<Id>): boolean {
  const r = sectionOf(doc, slideIndex);
  return !!r && collapsed.has(r.section.id);
}

const newId = () => `sec-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** 살아 있는 구역만 남긴다 (SetSections 는 시작 슬라이드가 문서에 있어야 한다) */
const liveSections = (doc: Presentation) => sectionRanges(doc).map((r) => r.section);

const setSections = (sections: Section[]): Command => ({ type: "setSections", sections });

/** 현재 슬라이드 앞에 새 구역을 만들고 이름 입력란을 연다. 첫 슬라이드에 구역이 없으면 "기본 구역"도 만든다 */
export async function addSection(slideId: Id | null = editor().currentSlideId): Promise<Id | null> {
  const doc = editor().doc;
  if (!doc || !slideId || editor().view === "master") return null;
  const at = doc.slides.findIndex((s) => s.id === slideId);
  if (at < 0) return null;
  const sections = liveSections(doc);
  const existing = sections.find((s) => s.first === slideId);
  if (existing) {
    useSections.getState().setRenaming(existing.id);
    return existing.id;
  }
  const next = [...sections];
  if (at > 0 && !next.some((s) => s.first === doc.slides[0].id)) next.push({ id: newId(), name: "기본 구역", first: doc.slides[0].id });
  const id = newId();
  next.push({ id, name: "제목 없는 구역", first: slideId });
  if (!(await editor().apply(setSections(next)))) return null;
  useSections.getState().setRenaming(id);
  return id;
}

export async function renameSection(id: Id, name: string) {
  const doc = editor().doc;
  const n = name.trim();
  if (!doc || !n) return;
  const sections = liveSections(doc);
  if (!sections.some((s) => s.id === id && s.name !== n)) return;
  await editor().apply(setSections(sections.map((s) => (s.id === id ? { ...s, name: n } : s))));
}

/** 구역만 없앤다 (슬라이드는 앞 구역에 합쳐진다) */
export async function removeSection(id: Id) {
  const doc = editor().doc;
  if (!doc) return;
  await editor().apply(setSections(liveSections(doc).filter((s) => s.id !== id)));
}

/** 구역과 그 안의 슬라이드를 모두 지운다. 슬라이드가 하나도 남지 않으면 하지 않는다 */
export async function removeSectionAndSlides(id: Id): Promise<boolean> {
  const doc = editor().doc;
  const r = sectionRanges(doc).find((x) => x.section.id === id);
  if (!doc || !r || r.end - r.start >= doc.slides.length) return false;
  const slides = doc.slides.slice(r.start, r.end).map((s) => s.id);
  const commands: Command[] = [setSections(liveSections(doc).filter((s) => s.id !== id)), ...slides.map((slideId): Command => ({ type: "deleteSlide", slideId }))];
  return editor().apply({ type: "batch", commands });
}

export async function removeAllSections() {
  if (!editor().doc?.sections?.length) return;
  await editor().apply(setSections([]));
}

/** 구역을 통째로 앞(-1)이나 뒤(+1) 구역과 자리를 바꾼다 */
export async function moveSection(id: Id, dir: -1 | 1) {
  const doc = editor().doc;
  const ranges = sectionRanges(doc);
  const i = ranges.findIndex((r) => r.section.id === id);
  if (!doc || i < 0) return;
  // 늘 "뒤 구역의 슬라이드를 앞 구역 자리로 차례로 옮기기" 로 바꾼다
  const [front, back] = dir < 0 ? [ranges[i - 1], ranges[i]] : [ranges[i], ranges[i + 1]];
  if (!front || !back) return;
  const moving = doc.slides.slice(back.start, back.end).map((s) => s.id);
  const commands = moving.map((slideId, k): Command => ({ type: "moveSlide", slideId, toIndex: front.start + k }));
  await editor().apply(commands.length === 1 ? commands[0] : { type: "batch", commands });
}

export function collapseAll() {
  useSections.getState().setCollapsed(sectionRanges(editor().doc).map((r) => r.section.id));
}

export function expandAll() {
  useSections.getState().setCollapsed([]);
}
