import type { Editor, JSONContent } from "@tiptap/react";
import type { Paragraph, Run, TextAlign, TextContent } from "../model.ts";

/**
 * 코어 텍스트(문단·런)와 Tiptap JSON 사이 변환, 그리고 편집 중인 Tiptap 인스턴스 등록.
 * 스키마에 있는 마크만 오가므로 붙여넣기도 자동으로 정리된다 (DESIGN §10).
 */

type Mark = { type: string; attrs?: Record<string, unknown> };

const ALIGNS: TextAlign[] = ["left", "center", "right", "justify"];

// ---------- 코어 → Tiptap ----------

export function runMarks(r: Run): Mark[] {
  const marks: Mark[] = [];
  if (r.bold) marks.push({ type: "bold" });
  if (r.italic) marks.push({ type: "italic" });
  if (r.underline) marks.push({ type: "underline" });
  if (r.link) marks.push({ type: "link", attrs: { href: r.link } });
  const style: Record<string, string> = {};
  if (r.color) style.color = r.color;
  if (r.size) style.fontSize = `${r.size}px`;
  if (r.font) style.fontFamily = r.font;
  if (r.weight) style.fontWeight = String(r.weight);
  if (r.letterSpacing) style.letterSpacing = `${r.letterSpacing}em`;
  if (Object.keys(style).length) marks.push({ type: "textStyle", attrs: style });
  return marks;
}

function paragraphNode(p: Paragraph): JSONContent {
  const content: JSONContent[] = [];
  for (const r of p.runs) {
    const marks = runMarks(r);
    r.text.split("\n").forEach((part, i) => {
      if (i > 0) content.push({ type: "hardBreak", marks });
      if (part) content.push({ type: "text", text: part, ...(marks.length ? { marks } : {}) });
    });
  }
  const attrs: Record<string, unknown> = { textAlign: p.align };
  if (p.lineHeight) attrs.lineHeight = String(p.lineHeight);
  return { type: "paragraph", attrs, ...(content.length ? { content } : {}) };
}

export function toDoc(t: TextContent): JSONContent {
  const content: JSONContent[] = [];
  let list: JSONContent | null = null;
  for (const p of t.paragraphs) {
    if (!p.list) {
      list = null;
      content.push(paragraphNode(p));
      continue;
    }
    const type = p.list === "bullet" ? "bulletList" : "orderedList";
    if (!list || list.type !== type) {
      list = { type, content: [] };
      content.push(list);
    }
    list.content!.push({ type: "listItem", content: [paragraphNode(p)] });
  }
  if (!content.length) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

// ---------- Tiptap → 코어 ----------

export function marksRun(marks: Mark[] | undefined, text: string): Run {
  const r: Run = { text };
  for (const m of marks ?? []) {
    if (m.type === "bold") r.bold = true;
    else if (m.type === "italic") r.italic = true;
    else if (m.type === "underline") r.underline = true;
    else if (m.type === "link" && typeof m.attrs?.href === "string") r.link = m.attrs.href;
    else if (m.type === "textStyle") {
      const a = m.attrs ?? {};
      if (typeof a.color === "string" && a.color) r.color = a.color;
      const size = typeof a.fontSize === "string" ? parseFloat(a.fontSize) : NaN;
      if (size > 0) r.size = size;
      if (typeof a.fontFamily === "string" && a.fontFamily) r.font = a.fontFamily.replace(/^["']|["']$/g, "");
      const weight = typeof a.fontWeight === "string" ? parseInt(a.fontWeight, 10) : NaN;
      if (weight >= 100 && weight <= 900) r.weight = weight;
      const ls = typeof a.letterSpacing === "string" && a.letterSpacing.endsWith("em") ? parseFloat(a.letterSpacing) : NaN;
      if (Number.isFinite(ls) && ls !== 0) r.letterSpacing = ls;
    }
  }
  return r;
}

const sameStyle = (a: Run, b: Run) =>
  !!a.bold === !!b.bold &&
  !!a.italic === !!b.italic &&
  !!a.underline === !!b.underline &&
  a.color === b.color &&
  a.size === b.size &&
  a.font === b.font &&
  a.link === b.link &&
  a.weight === b.weight &&
  a.letterSpacing === b.letterSpacing;

function toParagraph(node: JSONContent, list: Paragraph["list"], fallback: Run): Paragraph {
  const runs: Run[] = [];
  for (const c of node.content ?? []) {
    const r = c.type === "hardBreak" ? marksRun(c.marks as Mark[], "\n") : c.type === "text" ? marksRun(c.marks as Mark[], c.text ?? "") : null;
    if (!r) continue;
    const last = runs[runs.length - 1];
    if (last && sameStyle(last, r)) last.text += r.text;
    else runs.push(r);
  }
  // 빈 문단은 서식만 이어받은 빈 런 하나 (코어는 <br> 로 그린다)
  if (!runs.length) runs.push({ ...fallback, text: "" });
  const align = node.attrs?.textAlign as TextAlign;
  const lh = parseFloat(String(node.attrs?.lineHeight ?? ""));
  return {
    runs,
    align: ALIGNS.includes(align) ? align : "left",
    ...(list ? { list } : {}),
    ...(lh > 0 ? { lineHeight: lh } : {}),
  };
}

export function fromDoc(doc: JSONContent, verticalAlign: TextContent["verticalAlign"], fallback: Run): TextContent {
  const paragraphs: Paragraph[] = [];
  const walk = (nodes: JSONContent[] | undefined, list: Paragraph["list"]) => {
    for (const n of nodes ?? []) {
      if (n.type === "paragraph") paragraphs.push(toParagraph(n, list, fallback));
      else if (n.type === "bulletList") walk(n.content, "bullet");
      else if (n.type === "orderedList") walk(n.content, "ordered");
      else if (n.type === "listItem") walk(n.content, list);
    }
  };
  walk(doc.content, undefined);
  if (!paragraphs.length) paragraphs.push({ runs: [{ ...fallback, text: "" }], align: "left" });
  return { paragraphs, verticalAlign };
}

// ---------- 편집 중인 인스턴스 (리본이 선택 영역에 서식을 적용할 때 사용) ----------

export interface ActiveRichText {
  editor: Editor;
  /** 현재 내용 (세로 맞춤 포함) */
  content: () => TextContent;
  /** 문단 단위 변경 등 내용을 통째로 바꿀 때 */
  replace: (t: TextContent) => void;
}

let active: ActiveRichText | null = null;
export const activeRichText = () => active;
export function setActiveRichText(a: ActiveRichText | null) {
  active = a;
}

/** 편집 중이면 선택 영역(없으면 전체)의 런에 fn 을 적용하고 true */
export function updateActiveRuns(fn: (r: Run) => void): boolean {
  if (!active) return false;
  const { editor } = active;
  const { state } = editor;
  const sel = state.selection;
  const from = sel.empty ? 0 : sel.from;
  const to = sel.empty ? state.doc.content.size : sel.to;
  const managed = ["bold", "italic", "underline", "link", "textStyle"].map((n) => state.schema.marks[n]).filter(Boolean);
  const tr = state.tr;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return;
    const start = Math.max(from, pos);
    const end = Math.min(to, pos + node.nodeSize);
    const run = marksRun(node.marks.map((m) => ({ type: m.type.name, attrs: m.attrs })), "");
    fn(run);
    for (const t of managed) tr.removeMark(start, end, t);
    for (const m of runMarks(run)) {
      const type = state.schema.marks[m.type];
      if (type) tr.addMark(start, end, type.create(m.attrs));
    }
  });
  editor.view.dispatch(tr);
  editor.commands.focus();
  return true;
}

/** 편집 중이면 내용 전체(문단 서식·세로 맞춤)에 edit 를 적용하고 true */
export function updateActiveText(edit: (t: TextContent) => void): boolean {
  if (!active) return false;
  const t = active.content();
  edit(t);
  active.replace(t);
  return true;
}
