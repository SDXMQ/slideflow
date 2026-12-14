import { useCallback, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { clone, findSlide, type ChartContent, type Content, type DiagramContent, type DiagramLayout, type Element, type Id, type TableCell, type TableContent } from "../model.ts";
import { insertElement, newElement } from "./actions.ts";
import { centered, stageSize } from "./insert.ts";
import { deleteCol, deleteRow, insertCol, insertRow, ownerOf, rangeRect, type CellRect } from "./tableSpans.ts";
import { editor, selectedElements, useEditor } from "./store.ts";
import { textToDiagram } from "./textTools.ts";

/**
 * 개체 요소(표·차트·다이어그램·수식·3D 모델) 공통 도우미.
 * 내용 변경은 코어 SetContent 커맨드 한 번으로 커밋한다 (Undo 1단계).
 */

export type ObjectType = "table" | "chart" | "diagram" | "equation" | "model3d";
type ContentOf<T extends Content["type"]> = Extract<Content, { type: T }>;

/** 하나만 선택된 요소가 그 종류면 돌려준다 */
export function selectedObject<T extends Content["type"]>(type: T): (Element & { content: ContentOf<T> }) | null {
  const sel = selectedElements();
  if (sel.length !== 1 || sel[0].content.type !== type) return null;
  return sel[0] as Element & { content: ContentOf<T> };
}

/** React 훅: 하나만 선택된 요소가 그 종류면 그 요소 */
export function useSelectedObject<T extends Content["type"]>(type: T): (Element & { content: ContentOf<T> }) | null {
  return useEditor((s) => {
    if (s.selection.length !== 1) return null;
    const slide = findSlide(s.doc, s.currentSlideId);
    const el = slide?.elements.find((e) => e.id === s.selection[0]);
    return el && el.content.type === type ? (el as Element & { content: ContentOf<T> }) : null;
  });
}

/** 개체 종류에 맞는 작업 창 열기 (차트 데이터·다이어그램 텍스트·수식·3D 모델·코드 블록) */
export function openObjectPane(type: string) {
  const pane = { chart: "chart", diagram: "diagram", equation: "equation", model3d: "model3d", frame: "autolayout", code: "codeBlock" }[type];
  if (pane && editor().rightPane !== pane) editor().toggleRightPane(pane);
}

export async function setContent(elementId: Id, content: Content) {
  await editor().apply({ type: "setContent", elementId, content });
}

/** 선택한 텍스트 상자 하나를 다이어그램(SmartArt 도해)으로 변환한다 */
export async function convertTextToDiagram(el: Element, layout: DiagramLayout) {
  if (el.content.type !== "text") return;
  const accent = editor().doc?.theme.colors[1];
  const diag = textToDiagram(el.content, layout, accent);
  const ok = await editor().apply({ type: "convertContent", elementId: el.id, content: { type: "diagram", ...diag } });
  if (ok) openObjectPane("diagram");
}

/** 선택된 개체 내용을 복사본으로 고쳐 커밋 */
export async function editObject<T extends Content["type"]>(type: T, edit: (c: ContentOf<T>) => void, id?: Id) {
  const el = id ? findElement(id) : selectedObject(type);
  if (!el || el.content.type !== type) return;
  const c = clone(el.content) as ContentOf<T>;
  edit(c);
  await setContent(el.id, c);
}

export function findElement(id: Id): Element | undefined {
  for (const s of editor().doc?.slides ?? []) {
    const el = s.elements.find((e) => e.id === id);
    if (el) return el;
  }
  return undefined;
}

// ---------- 표 ----------

/** 표 편집 상태: 편집 중인 표, 현재 칸, 아직 커밋하지 않은 칸 글자 */
interface TableEditState {
  elementId: Id | null;
  cell: [number, number];
  /** 여러 칸 고르기의 시작 칸 (Shift+클릭·끌기). 없으면 현재 칸 하나 */
  rangeFrom: [number, number] | null;
  /** 편집 중 글자 (행×열). 끝낼 때·리본 명령 때 코어에 커밋 */
  texts: string[][] | null;
  start: (id: Id, cell?: [number, number]) => void;
  setCell: (cell: [number, number]) => void;
  /** from 부터 to 까지 여러 칸 고르기 (to 가 현재 칸이 된다) */
  setRange: (from: [number, number] | null, to: [number, number]) => void;
  setText: (r: number, c: number, text: string) => void;
  stop: () => Promise<void>;
}

const textsOf = (t: TableContent) => t.rows.map((r) => r.cells.map((c) => c.text));

export const useTableEdit = create<TableEditState>()((set, get) => ({
  elementId: null,
  cell: [0, 0],
  rangeFrom: null,
  texts: null,
  start: (elementId, cell = [0, 0]) => {
    const el = findElement(elementId);
    if (el?.content.type !== "table") return;
    set({
      elementId,
      cell: ownerOf(el.content, cell),
      rangeFrom: null,
      texts: textsOf(el.content),
    });
  },
  setCell: (cell) => set({ cell, rangeFrom: null }),
  setRange: (rangeFrom, cell) => set({ rangeFrom, cell }),
  setText: (r, c, text) =>
    set((s) => {
      if (!s.texts) return {};
      const texts = s.texts.map((row) => row.slice());
      if (texts[r]) texts[r][c] = text;
      return { texts };
    }),
  stop: async () => {
    const id = get().elementId;
    if (!id) return;
    await editTable(() => {}, id);
    set({ elementId: null, texts: null, rangeFrom: null });
  },
}));

/** 표 내용 고치기. 편집 중인 표면 미커밋 글자를 먼저 합친 뒤 고치고, 편집 글자를 새 구조로 맞춘다 */
export async function editTable(edit: (t: TableContent) => void, id?: Id) {
  const st = useTableEdit.getState();
  const el = id ? findElement(id) : (selectedObject("table") ?? (st.elementId ? findElement(st.elementId) : undefined));
  if (!el || el.content.type !== "table") return;
  const t = clone(el.content);
  const editing = st.elementId === el.id && st.texts;
  if (editing) t.rows.forEach((row, r) => row.cells.forEach((cell, c) => (cell.text = st.texts?.[r]?.[c] ?? cell.text)));
  edit(t);
  if (editing) useTableEdit.setState({ texts: textsOf(t) });
  if (JSON.stringify(t) !== JSON.stringify(el.content)) await setContent(el.id, t);
}

export const emptyCell = (): TableCell => ({ text: "", align: "left" });

export function newTable(rows: number, cols: number): ContentOf<"table"> {
  return {
    type: "table",
    columns: Array(cols).fill(1),
    rows: Array.from({ length: rows }, () => ({
      height: 1,
      cells: Array.from({ length: cols }, emptyCell),
    })),
    headerRow: true,
    bandedRows: true,
    firstColumn: false,
    fontSize: 28,
  };
}

/** 현재 표 칸 (편집 중이면 그 칸, 아니면 마지막으로 고른 칸을 표 크기 안으로) */
export function currentCell(t: TableContent): [number, number] {
  const [r, c] = useTableEdit.getState().cell;
  return ownerOf(t, [Math.max(0, Math.min(r, t.rows.length - 1)), Math.max(0, Math.min(c, t.columns.length - 1))]);
}

/** 고른 칸들의 사각형 (병합 칸이 다 들어가게 넓힘). 여러 칸을 고르지 않았으면 현재 칸 */
export function currentRange(t: TableContent): CellRect {
  const st = useTableEdit.getState();
  const cur = currentCell(t);
  const from = st.rangeFrom ? ownerOf(t, [Math.min(st.rangeFrom[0], t.rows.length - 1), Math.min(st.rangeFrom[1], t.columns.length - 1)]) : cur;
  return rangeRect(t, from, cur);
}

/** 행·열 삽입/삭제. 표 하나가 남도록 마지막 행·열은 지우지 않는다. 병합 칸은 모양을 지킨다 */
export function tableOp(t: TableContent, op: "rowAbove" | "rowBelow" | "colLeft" | "colRight" | "delRow" | "delCol") {
  const rect = currentRange(t);
  const [r, c] = currentCell(t);
  switch (op) {
    case "rowAbove":
    case "rowBelow": {
      const at = op === "rowAbove" ? rect.r0 : rect.r1 + 1;
      insertRow(t, at, t.rows[Math.min(at, t.rows.length - 1)].height, emptyCell);
      useTableEdit.getState().setCell([at, c]);
      break;
    }
    case "colLeft":
    case "colRight": {
      const at = op === "colLeft" ? rect.c0 : rect.c1 + 1;
      insertCol(t, at, t.columns[Math.min(at, t.columns.length - 1)], emptyCell);
      useTableEdit.getState().setCell([r, at]);
      break;
    }
    case "delRow":
      for (let i = Math.min(rect.r1, t.rows.length - 1); i >= rect.r0 && t.rows.length > 1; i--) deleteRow(t, i);
      useTableEdit.getState().setCell([Math.min(rect.r0, t.rows.length - 1), c]);
      break;
    case "delCol":
      for (let i = Math.min(rect.c1, t.columns.length - 1); i >= rect.c0 && t.columns.length > 1; i--) deleteCol(t, i);
      useTableEdit.getState().setCell([r, Math.min(rect.c0, t.columns.length - 1)]);
      break;
  }
}

/** 표 삽입 (가운데, 행 수에 맞춘 높이) 후 첫 칸 편집 시작 */
export async function insertTable(rows: number, cols: number) {
  const { width } = stageSize();
  const w = Math.min(width * 0.8, Math.max(480, cols * 220));
  const h = Math.min(800, rows * 72);
  const id = await insertElement(newElement(newTable(rows, cols), centered(w, h)));
  if (id) {
    editor().setSelection([id]);
    useTableEdit.getState().start(id, [0, 0]);
  }
}

// ---------- 차트 ----------

export const CHART_KINDS: { kind: ChartContent["kind"]; name: string }[] = [
  { kind: "column", name: "세로 막대형" },
  { kind: "stackedColumn", name: "누적 세로 막대형" },
  { kind: "bar", name: "가로 막대형" },
  { kind: "stackedBar", name: "누적 가로 막대형" },
  { kind: "line", name: "꺾은선형" },
  { kind: "area", name: "영역형" },
  { kind: "pie", name: "원형" },
  { kind: "doughnut", name: "도넛형" },
];

export function sampleChart(kind: ChartContent["kind"]): ContentOf<"chart"> {
  const pie = kind === "pie" || kind === "doughnut";
  return {
    type: "chart",
    kind,
    categories: pie ? ["제품 A", "제품 B", "제품 C", "기타"] : ["1분기", "2분기", "3분기", "4분기"],
    series: pie
      ? [{ name: "판매 비율", values: [42, 28, 18, 12] }]
      : [
          { name: "계열 1", values: [4.3, 2.5, 3.5, 4.5] },
          { name: "계열 2", values: [2.4, 4.4, 1.8, 2.8] },
          { name: "계열 3", values: [2, 2, 3, 5] },
        ],
    title: "",
    legend: "bottom",
    dataLabels: pie,
    gridlines: true,
    fontSize: 22,
    animate: true,
  };
}

/** 차트 삽입 후 데이터 창 열기 */
export async function insertChart(kind: ChartContent["kind"]) {
  const id = await insertElement(newElement(sampleChart(kind), centered(1100, 640)));
  if (id) openObjectPane("chart");
}

/** 엑셀·시트에서 복사한 표(탭·줄바꿈)를 차트 데이터로. 첫 행 = 계열 이름, 첫 열 = 항목 이름 */
export function parseChartTsv(text: string): Pick<ChartContent, "categories" | "series"> | null {
  const rows = text
    .replace(/\r/g, "")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => l.split("\t"));
  if (rows.length < 2 || rows[0].length < 2) return null;
  const names = rows[0].slice(1);
  const body = rows.slice(1);
  const series = names.map((name, si) => ({
    name: name.trim() || `계열 ${si + 1}`,
    values: body.map((r) => parseNumber(r[si + 1])),
  }));
  return { categories: body.map((r) => r[0]?.trim() ?? ""), series };
}

export function parseNumber(s: string | undefined): number | null {
  if (s === undefined) return null;
  const t = s.replace(/[,\s%₩$]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// ---------- 작업 창 공용: 입력 중 사본 ----------

/**
 * 작업 창에서 개체 내용을 고치는 훅. 입력은 사본에 바로 반영하고 잠시 멈추면(350ms) 한 번 커밋한다.
 * 다른 요소를 고르거나 창을 닫으면 남은 변경을 커밋한다. 밖에서 바뀌면(Undo 등) 사본을 다시 맞춘다.
 */
export function useObjectDraft<T extends Content["type"]>(type: T) {
  const el = useSelectedObject(type);
  const [draft, setDraft] = useState<ContentOf<T> | null>(el ? (el.content as ContentOf<T>) : null);
  const pending = useRef<{ id: Id; content: ContentOf<T> } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    pending.current = null;
    if (p) void setContent(p.id, p.content);
  }, []);

  useEffect(() => {
    if (!pending.current) setDraft(el ? (el.content as ContentOf<T>) : null);
  }, [el]);
  useEffect(() => flush, [el?.id, flush]);

  const update = useCallback(
    (fn: (c: ContentOf<T>) => void, now = false) => {
      if (!el) return;
      const base = pending.current?.id === el.id ? pending.current.content : (el.content as ContentOf<T>);
      const next = clone(base);
      fn(next);
      pending.current = { id: el.id, content: next };
      setDraft(next);
      window.clearTimeout(timer.current);
      if (now) flush();
      else timer.current = window.setTimeout(flush, 350);
    },
    [el, flush],
  );
  return { el, draft, update, flush };
}

// ---------- 다이어그램 ----------

export const DIAGRAM_LAYOUTS: {
  layout: DiagramContent["layout"];
  name: string;
}[] = [
  { layout: "process", name: "프로세스" },
  { layout: "chevron", name: "단계 (갈매기형)" },
  { layout: "cycle", name: "주기" },
  { layout: "hierarchy", name: "계층 구조 (조직도)" },
  { layout: "list", name: "목록" },
  { layout: "pyramid", name: "피라미드" },
  { layout: "funnel", name: "깔때기" },
  { layout: "venn", name: "벤 다이어그램" },
  { layout: "radial", name: "방사형" },
  { layout: "timeline", name: "타임라인" },
];

const DIAGRAM_SAMPLES: Partial<Record<DiagramContent["layout"], [string, number][]>> = {
  hierarchy: [
    ["대표", 0],
    ["개발", 1],
    ["디자인", 1],
    ["영업", 1],
  ],
  venn: [
    ["기술", 0],
    ["디자인", 0],
    ["사업", 0],
  ],
  radial: [
    ["핵심 가치", 0],
    ["고객", 1],
    ["품질", 1],
    ["속도", 1],
    ["신뢰", 1],
  ],
  pyramid: [
    ["비전", 0],
    ["전략", 0],
    ["실행", 0],
  ],
  funnel: [
    ["방문", 0],
    ["가입", 0],
    ["구매", 0],
  ],
};

export function sampleDiagram(layout: DiagramContent["layout"]): ContentOf<"diagram"> {
  const items = DIAGRAM_SAMPLES[layout] ?? [
    ["기획", 0],
    ["개발", 0],
    ["출시", 0],
  ];
  return {
    type: "diagram",
    layout,
    palette: "accent",
    items: items.map(([text, level]) => ({ text, level })),
  };
}

export async function insertDiagram(layout: DiagramContent["layout"]) {
  const id = await insertElement(newElement(sampleDiagram(layout), centered(1200, 600)));
  if (id) openObjectPane("diagram");
}

/** 다이어그램 항목 ↔ 개요 글 (한 줄에 하나, 앞의 탭 하나 = 한 단계 들여쓰기) */
export function diagramToOutline(items: DiagramContent["items"]): string {
  return items.map((i) => "\t".repeat(i.level) + i.text).join("\n");
}

export function outlineToDiagram(text: string): DiagramContent["items"] {
  return text
    .split("\n")
    .map((line) => {
      const m = /^[\t ]*/.exec(line)?.[0] ?? "";
      const level = [...m].reduce((n, ch) => n + (ch === "\t" ? 1 : 0.5), 0);
      return {
        text: line.slice(m.length).trim(),
        level: Math.min(6, Math.floor(level)),
      };
    })
    .filter((i) => i.text !== "");
}

// ---------- 수식 ----------

export async function insertEquation(latex = "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}") {
  const content: ContentOf<"equation"> = {
    type: "equation",
    latex,
    fontSize: 56,
    align: "center",
  };
  const id = await insertElement(newElement(content, centered(900, 220)));
  if (id) openObjectPane("equation");
}

/** 수식 창 서식 단추: [이름, 넣을 LaTeX, 커서를 둘 위치(넣은 글 안 오프셋, 없으면 끝)] */
export const EQUATION_SNIPPETS: {
  group: string;
  items: [string, string, number?][];
}[] = [
  {
    group: "구조",
    items: [
      ["분수", "\\frac{}{}", 6],
      ["위 첨자", "^{}", 2],
      ["아래 첨자", "_{}", 2],
      ["제곱근", "\\sqrt{}", 6],
      ["n제곱근", "\\sqrt[n]{}", 9],
      ["합", "\\sum_{i=1}^{n} ", undefined],
      ["적분", "\\int_{a}^{b} ", undefined],
      ["극한", "\\lim_{x \\to \\infty} ", undefined],
      ["괄호", "\\left( \\right)", 7],
      ["행렬", "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}", undefined],
      ["경우", "\\begin{cases} a & x > 0 \\\\ b & \\text{그 외} \\end{cases}", undefined],
      ["글자", "\\text{}", 6],
    ],
  },
  {
    group: "기호",
    items: [
      ["±", "\\pm "],
      ["×", "\\times "],
      ["÷", "\\div "],
      ["·", "\\cdot "],
      ["≤", "\\le "],
      ["≥", "\\ge "],
      ["≠", "\\ne "],
      ["≈", "\\approx "],
      ["∞", "\\infty "],
      ["→", "\\to "],
      ["∈", "\\in "],
      ["∂", "\\partial "],
      ["∇", "\\nabla "],
      ["∀", "\\forall "],
      ["∃", "\\exists "],
      ["⇒", "\\Rightarrow "],
    ],
  },
  {
    group: "그리스 문자",
    items: ["alpha:α", "beta:β", "gamma:γ", "delta:δ", "epsilon:ε", "theta:θ", "lambda:λ", "mu:μ", "pi:π", "sigma:σ", "phi:φ", "omega:ω", "Delta:Δ", "Sigma:Σ", "Omega:Ω"].map(
      (g) => {
        const [name, sym] = g.split(":");
        return [sym, `\\${name} `] as [string, string];
      },
    ),
  },
];

/** 자주 쓰는 수식 */
export const EQUATION_PRESETS: [string, string][] = [
  ["근의 공식", "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}"],
  ["피타고라스 정리", "a^2 + b^2 = c^2"],
  ["원의 넓이", "A = \\pi r^2"],
  ["이항 정리", "(x + y)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^{n-k} y^k"],
  ["오일러 등식", "e^{i\\pi} + 1 = 0"],
  ["정규 분포", "f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}"],
  ["미분의 정의", "f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}"],
  ["질량-에너지", "E = mc^2"],
];
