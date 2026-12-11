import { create } from "zustand";
import { clone, type Element, type Id, type Paragraph, type Slide } from "../model.ts";
import { addSlide } from "./actions.ts";
import { slideFor } from "./layouts.ts";
import { editor } from "./store.ts";

/**
 * 개요 보기: 왼쪽 슬라이드 목록 대신 제목·본문을 글 개요로 보여 주고 고친다 (보기 탭 → 개요 보기).
 * 제목 개체 틀 = 슬라이드 제목 줄, 본문 개체 틀의 단락 = 들여쓴 줄 (단락 수준 = 들여쓰기).
 */

export const OUTLINE_MAX_LEVEL = 8;

interface OutlineUi {
  open: boolean;
  /** 다음에 포커스할 줄 "slideId:title" 또는 "slideId:줄번호" */
  focus: string | null;
  setOpen: (open: boolean) => void;
  setFocus: (focus: string | null) => void;
}

export const useOutline = create<OutlineUi>()((set) => ({
  open: false,
  focus: null,
  setOpen: (open) => set({ open }),
  setFocus: (focus) => set({ focus }),
}));

export interface OutlineLine {
  text: string;
  level: number;
  /** 원래 단락 번호 (서식을 이어받는다). 새로 만든 줄은 나눈 줄의 번호 */
  from?: number;
}

export const titleOf = (slide: Slide) => slide.elements.find((e) => e.placeholder?.kind === "title");
export const bodyOf = (slide: Slide) =>
  slide.elements
    .filter((e) => e.placeholder?.kind === "body" && e.content.type === "text")
    .sort((a, b) => (a.placeholder?.index ?? 0) - (b.placeholder?.index ?? 0))[0];

const paraText = (p: Paragraph) => p.runs.map((r) => r.text).join("");

export function linesOf(el: Element | undefined): OutlineLine[] {
  if (!el || el.content.type !== "text") return [];
  return el.content.paragraphs.map((p, i) => ({ text: paraText(p), level: p.level ?? 0, from: i }));
}

export function titleText(slide: Slide): string {
  const t = titleOf(slide);
  return t && t.content.type === "text" ? t.content.paragraphs.map(paraText).join(" ") : "";
}

/** 줄 목록을 단락으로: 글이 그대로인 단락은 서식을 지키고, 바뀐 단락은 원래(또는 앞) 단락 첫 런의 서식으로 다시 만든다 */
function toParagraphs(old: Paragraph[], lines: OutlineLine[]): Paragraph[] {
  const template: Paragraph = old[0] ?? { runs: [{ text: "" }], align: "left" };
  const used = new Set<number>();
  const out: Paragraph[] = [];
  for (const line of lines) {
    const src = line.from !== undefined ? old[line.from] : undefined;
    const base = src ?? out[out.length - 1] ?? template;
    const p = clone(base);
    if (line.level) p.level = Math.min(OUTLINE_MAX_LEVEL, line.level);
    else delete p.level;
    const keep = src && !used.has(line.from!) && paraText(src) === line.text;
    if (line.from !== undefined) used.add(line.from);
    if (keep) {
      out.push(p);
      continue;
    }
    const run = clone(base.runs[0] ?? { text: "" });
    delete run.link;
    p.runs = [{ ...run, text: line.text }];
    out.push(p);
  }
  return out;
}

function sameLines(a: OutlineLine[], b: OutlineLine[]) {
  return a.length === b.length && a.every((x, i) => x.text === b[i].text && x.level === b[i].level);
}

/** 제목 줄 저장 (줄바꿈 없는 한 단락) */
export async function commitTitle(slideId: Id, text: string) {
  const slide = editor().doc?.slides.find((s) => s.id === slideId);
  const el = slide && titleOf(slide);
  if (!el || el.content.type !== "text" || titleText(slide) === text) return;
  const { type: _t, ...content } = clone(el.content);
  content.paragraphs = toParagraphs(content.paragraphs.slice(0, 1), [{ text, level: 0 }]);
  await editor().apply({ type: "setTextContent", elementId: el.id, content });
}

/** 본문 줄 저장. 줄이 하나도 없으면 빈 단락 하나를 남긴다 */
export async function commitBody(slideId: Id, lines: OutlineLine[]) {
  const slide = editor().doc?.slides.find((s) => s.id === slideId);
  const el = slide && bodyOf(slide);
  if (!el || el.content.type !== "text") return;
  const next = lines.length ? lines : [{ text: "", level: 0 }];
  if (sameLines(linesOf(el), next)) return;
  const { type: _t, ...content } = clone(el.content);
  content.paragraphs = toParagraphs(content.paragraphs, next);
  await editor().apply({ type: "setTextContent", elementId: el.id, content });
}

/** 이 슬라이드 뒤에 "제목 및 내용" 슬라이드를 넣고 제목 줄로 간다 */
export async function newSlideAfter(slideId: Id) {
  editor().selectSlide(slideId);
  const id = await addSlide(slideFor(editor().doc));
  if (id) useOutline.getState().setFocus(`${id}:title`);
}
