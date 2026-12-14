import type { Editor, JSONContent } from "@tiptap/react";
import { MAX_LIST_LEVEL, type Paragraph, type Run, type TextAlign, type TextContent } from "../model.ts";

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
  if (r.strike) marks.push({ type: "strike" });
  if (r.link) marks.push({ type: "link", attrs: { href: r.link } });
  const style: Record<string, string> = {};
  if (r.color) style.color = r.color;
  if (r.size) style.fontSize = `${r.size}px`;
  if (r.font) style.fontFamily = r.font;
  if (r.weight) style.fontWeight = String(r.weight);
  if (r.letterSpacing) style.letterSpacing = `${r.letterSpacing}em`;
  if (r.highlight) style.backgroundColor = r.highlight;
  if (r.script) style.verticalAlign = r.script;
  if (Object.keys(style).length) marks.push({ type: "textStyle", attrs: style });
  return marks;
}

/** 빈 문단·초기 커서에 물려줄 기본 런 서식 (size 가 있는 첫 런 우선, 없으면 첫 문단 첫 런) */
export function fallbackRunOf(t: TextContent): Run {
  for (const p of t.paragraphs) {
    for (const r of p.runs) {
      if (r.size && r.size > 0) return { ...r, text: "" };
    }
  }
  return { ...(t.paragraphs[0]?.runs[0] ?? { text: "" }), text: "" };
}

export interface EditorBaseStyle {
  fontSize?: string;
  fontWeight?: number;
  fontStyle?: "italic";
  fontFamily?: string;
  color?: string;
  letterSpacing?: string;
}

/**
 * `.text-editor` 컨테이너에 적용할 기본 타이포그래피 스타일.
 * - `fontSize`: 커서 위치 활성 크기(activeSize) → fallback 런 크기 순으로 지정해 `:root` 의 13px 상속을 막는다.
 * - `fontWeight`·`fontStyle`·`fontFamily`·`color`·`letterSpacing`: 모든 비어있지 않은 런(없으면 fallback)이
 *   같은 값을 공유할 때만 컨테이너에 반영해 혼합 서식 텍스트 상자에서 다른 런에 번지지 않게 한다.
 */
export function editorBaseStyle(t: TextContent, activeSize?: number | null): EditorBaseStyle {
  const fb = fallbackRunOf(t);
  const out: EditorBaseStyle = {};
  const size = activeSize && activeSize > 0 ? activeSize : fb.size;
  if (size && size > 0) out.fontSize = `${size}px`;

  const nonEmpty = t.paragraphs.flatMap((p) => p.runs).filter((r) => r.text.length > 0);
  const sample = nonEmpty.length ? nonEmpty : [fb];

  const weightOf = (r: Run) => r.weight ?? (r.bold ? 700 : 400);
  const w0 = weightOf(sample[0]);
  if (w0 !== 400 && sample.every((r) => weightOf(r) === w0)) out.fontWeight = w0;
  if (sample.every((r) => !!r.italic)) out.fontStyle = "italic";
  if (sample[0].font && sample.every((r) => r.font === sample[0].font)) out.fontFamily = sample[0].font;
  if (sample[0].color && sample.every((r) => r.color === sample[0].color)) out.color = sample[0].color;
  if (sample[0].letterSpacing && sample.every((r) => r.letterSpacing === sample[0].letterSpacing)) {
    out.letterSpacing = `${sample[0].letterSpacing}em`;
  }
  return out;
}

/** 문단 서식 중 Tiptap 문단 속성으로 들고 다니는 것 (typography.ts) */
const PARA_NUMS = ["indent", "firstLine", "spaceBefore", "spaceAfter"] as const;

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
  for (const k of PARA_NUMS) if (p[k] !== undefined) attrs[k] = p[k];
  return { type: "paragraph", attrs, ...(content.length ? { content } : {}) };
}

export function toDoc(t: TextContent): JSONContent {
  const content: JSONContent[] = [];
  // 열린 목록들 (바깥부터). 수준 n 의 목록은 수준 n-1 목록의 마지막 항목 안에 있다 (코어 render_text 와 같은 규칙)
  const open: JSONContent[] = [];
  for (const p of t.paragraphs) {
    if (!p.list) {
      open.length = 0;
      content.push(paragraphNode(p));
      continue;
    }
    const type = p.list === "bullet" ? "bulletList" : "orderedList";
    const depth = Math.min(Math.min(p.level ?? 0, MAX_LIST_LEVEL) + 1, open.length + 1);
    open.length = Math.min(open.length, depth);
    if (open.length === depth && open[depth - 1].type !== type) open.length = depth - 1;
    if (open.length < depth) {
      const list: JSONContent = { type, content: [] };
      if (type === "orderedList" && p.start && p.start !== 1) list.attrs = { start: p.start };
      if (open.length === 0) content.push(list);
      else {
        const parent = open[open.length - 1].content!;
        parent[parent.length - 1].content!.push(list);
      }
      open.push(list);
    }
    // markerSize: 기호 크기를 첫 글자 크기에 맞추는 표시용 값 (코어 paragraph_css 와 같게, 되읽지 않는다)
    const attrs = { ...(p.marker && { marker: p.marker }), ...(p.runs[0]?.size && { markerSize: p.runs[0].size }) };
    open[depth - 1].content!.push({ type: "listItem", ...(Object.keys(attrs).length ? { attrs } : {}), content: [paragraphNode(p)] });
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
    else if (m.type === "strike") r.strike = true;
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
      if (typeof a.backgroundColor === "string" && a.backgroundColor) r.highlight = a.backgroundColor;
      if (a.verticalAlign === "super" || a.verticalAlign === "sub") r.script = a.verticalAlign;
    }
  }
  return r;
}

const sameStyle = (a: Run, b: Run) =>
  !!a.bold === !!b.bold &&
  !!a.italic === !!b.italic &&
  !!a.underline === !!b.underline &&
  !!a.strike === !!b.strike &&
  a.script === b.script &&
  a.highlight === b.highlight &&
  a.color === b.color &&
  a.size === b.size &&
  a.font === b.font &&
  a.link === b.link &&
  a.weight === b.weight &&
  a.letterSpacing === b.letterSpacing;

/** 목록 문단의 목록 정보 */
interface ListInfo {
  list: NonNullable<Paragraph["list"]>;
  level: number;
  marker?: string;
  start?: number;
}

function toParagraph(node: JSONContent, li: ListInfo | undefined, fallback: Run): Paragraph {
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
  const p: Paragraph = {
    runs,
    align: ALIGNS.includes(align) ? align : "left",
    ...(li ? { list: li.list } : {}),
    ...(lh > 0 ? { lineHeight: lh } : {}),
  };
  if (li?.level) p.level = li.level;
  if (li?.marker) p.marker = li.marker;
  if (li?.start !== undefined && li.start !== 1) p.start = li.start;
  for (const k of PARA_NUMS) {
    const v = node.attrs?.[k];
    if (typeof v === "number" && Number.isFinite(v)) p[k] = v;
  }
  return p;
}

export function fromDoc(doc: JSONContent, verticalAlign: TextContent["verticalAlign"], fallback: Run): TextContent {
  const paragraphs: Paragraph[] = [];
  // level: 지금 목록 깊이 (바깥 목록 = 0). start 는 목록의 첫 문단에만 붙인다.
  const walk = (nodes: JSONContent[] | undefined, li: ListInfo | undefined) => {
    for (const n of nodes ?? []) {
      if (n.type === "paragraph") {
        paragraphs.push(toParagraph(n, li, fallback));
        if (li) li = { ...li, start: undefined };
      } else if (n.type === "bulletList" || n.type === "orderedList") {
        const level = li ? Math.min(li.level + 1, MAX_LIST_LEVEL) : 0;
        const start = n.type === "orderedList" ? Number(n.attrs?.start ?? 1) : undefined;
        let first: number | undefined = start;
        for (const item of n.content ?? []) {
          const marker = typeof item.attrs?.marker === "string" && item.attrs.marker ? item.attrs.marker : undefined;
          walk(item.content, { list: n.type === "bulletList" ? "bullet" : "ordered", level, marker, start: first });
          first = undefined;
        }
      }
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
  const managed = ["bold", "italic", "underline", "strike", "link", "textStyle"].map((n) => state.schema.marks[n]).filter(Boolean);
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
  refocus(editor);
  return true;
}

/**
 * 적용한 뒤 글 상자로 초점을 돌려준다. 단, 사용자가 리본·미니 도구 모음의 입력 칸에서
 * 아직 치고 있으면 빼앗지 않는다 (빼앗으면 이어 친 글자·Enter 가 선택한 글을 덮어쓴다).
 */
function refocus(editor: Editor) {
  const el = typeof document !== "undefined" ? document.activeElement : null;
  if (el instanceof HTMLElement && el.matches("input, textarea, select") && !editor.view.dom.contains(el)) return;
  editor.commands.focus();
}

/** 편집 중이면 내용 전체(문단 서식·세로 맞춤)에 edit 를 적용하고 true */
export function updateActiveText(edit: (t: TextContent) => void): boolean {
  if (!active) return false;
  const t = active.content();
  edit(t);
  active.replace(t);
  return true;
}
