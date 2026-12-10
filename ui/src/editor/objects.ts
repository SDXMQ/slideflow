import { create } from "zustand";
import { clone, type Content, type Element, type Id, type TableCell, type TableContent } from "../model.ts";
import { insertElement, newElement } from "./actions.ts";
import { centered, stageSize } from "./insert.ts";
import { editor, selectedElements, useEditor } from "./store.ts";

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
    const slide = s.doc?.slides.find((x) => x.id === s.currentSlideId);
    const el = slide?.elements.find((e) => e.id === s.selection[0]);
    return el && el.content.type === type ? (el as Element & { content: ContentOf<T> }) : null;
  });
}

/** 개체 종류에 맞는 작업 창 열기 (차트 데이터·다이어그램 텍스트·수식·3D 모델) */
export function openObjectPane(type: string) {
  const pane = { chart: "chart", diagram: "diagram", equation: "equation", model3d: "model3d" }[type];
  if (pane && editor().rightPane !== pane) editor().toggleRightPane(pane);
}

export async function setContent(elementId: Id, content: Content) {
  await editor().apply({ type: "setContent", elementId, content });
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
  /** 편집 중 글자 (행×열). 끝낼 때·리본 명령 때 코어에 커밋 */
  texts: string[][] | null;
  start: (id: Id, cell?: [number, number]) => void;
  setCell: (cell: [number, number]) => void;
  setText: (r: number, c: number, text: string) => void;
  stop: () => Promise<void>;
}

const textsOf = (t: TableContent) => t.rows.map((r) => r.cells.map((c) => c.text));

export const useTableEdit = create<TableEditState>()((set, get) => ({
  elementId: null,
  cell: [0, 0],
  texts: null,
  start: (elementId, cell = [0, 0]) => {
    const el = findElement(elementId);
    if (el?.content.type !== "table") return;
    set({ elementId, cell, texts: textsOf(el.content) });
  },
  setCell: (cell) => set({ cell }),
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
    set({ elementId: null, texts: null });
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
    rows: Array.from({ length: rows }, () => ({ height: 1, cells: Array.from({ length: cols }, emptyCell) })),
    headerRow: true,
    bandedRows: true,
    firstColumn: false,
    fontSize: 28,
  };
}

/** 현재 표 칸 (편집 중이면 그 칸, 아니면 마지막으로 고른 칸을 표 크기 안으로) */
export function currentCell(t: TableContent): [number, number] {
  const [r, c] = useTableEdit.getState().cell;
  return [Math.min(r, t.rows.length - 1), Math.min(c, t.columns.length - 1)];
}

/** 행·열 삽입/삭제. 표 하나가 남도록 마지막 행·열은 지우지 않는다 */
export function tableOp(t: TableContent, op: "rowAbove" | "rowBelow" | "colLeft" | "colRight" | "delRow" | "delCol") {
  const [r, c] = currentCell(t);
  const cols = t.columns.length;
  switch (op) {
    case "rowAbove":
    case "rowBelow": {
      const at = op === "rowAbove" ? r : r + 1;
      t.rows.splice(at, 0, { height: t.rows[r].height, cells: Array.from({ length: cols }, emptyCell) });
      useTableEdit.getState().setCell([at, c]);
      break;
    }
    case "colLeft":
    case "colRight": {
      const at = op === "colLeft" ? c : c + 1;
      t.columns.splice(at, 0, t.columns[c]);
      t.rows.forEach((row) => row.cells.splice(at, 0, emptyCell()));
      useTableEdit.getState().setCell([r, at]);
      break;
    }
    case "delRow":
      if (t.rows.length > 1) t.rows.splice(r, 1);
      break;
    case "delCol":
      if (cols > 1) {
        t.columns.splice(c, 1);
        t.rows.forEach((row) => row.cells.splice(c, 1));
      }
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
