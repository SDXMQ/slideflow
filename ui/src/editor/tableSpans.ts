import type { TableCell, TableContent } from "../model.ts";

/**
 * 표 셀 병합·분할 도우미. 표는 늘 행×열 칸을 다 갖고, 병합된 칸(왼쪽 위 칸)의
 * colSpan·rowSpan 이 가리는 칸은 남겨 두되 그리지 않는다 (코어 TableContent::covering 과 같은 규칙).
 */

export type Cell = [number, number];
export interface CellRect {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/** (r, c) 칸이 적어 둔 병합 크기를 표 안으로 자른 값 */
function rawSpan(t: TableContent, r: number, c: number): [number, number] {
  const cell = t.rows[r]?.cells[c];
  const cs = Math.max(1, Math.min(Math.floor(cell?.colSpan ?? 1) || 1, t.columns.length - c));
  const rs = Math.max(1, Math.min(Math.floor(cell?.rowSpan ?? 1) || 1, t.rows.length - r));
  return [cs, rs];
}

/** 칸마다 그 칸을 그리는 칸. 자기 자신이면 보이는 칸, 아니면 가려진 칸 */
export function covering(t: TableContent): Cell[][] {
  const nr = t.rows.length;
  const nc = t.columns.length;
  const owner: (Cell | null)[][] = Array.from({ length: nr }, () => Array<Cell | null>(nc).fill(null));
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      if (owner[r][c]) continue;
      const [cs, rs] = rawSpan(t, r, c);
      let cs2 = cs;
      for (let cc = c; cc < c + cs; cc++) {
        if (owner[r][cc]) {
          cs2 = cc - c;
          break;
        }
      }
      cs2 = Math.max(1, cs2);
      let rs2 = rs;
      outer: for (let rr = r; rr < r + rs; rr++) {
        for (let cc = c; cc < c + cs2; cc++) {
          if (owner[rr][cc]) {
            rs2 = rr - r;
            break outer;
          }
        }
      }
      for (let rr = r; rr < r + Math.max(1, rs2); rr++) for (let cc = c; cc < c + cs2; cc++) owner[rr][cc] = [r, c];
    }
  }
  return owner.map((row, r) => row.map((o, c) => o ?? [r, c]));
}

const same = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];

/** 보이는 칸 목록과 실제 크기 */
export function anchors(t: TableContent, owner = covering(t)): { r: number; c: number; cs: number; rs: number }[] {
  const out: { r: number; c: number; cs: number; rs: number }[] = [];
  owner.forEach((row, r) =>
    row.forEach((o, c) => {
      if (!same(o, [r, c])) return;
      let cs = 1;
      while (c + cs < row.length && same(row[c + cs], [r, c])) cs++;
      let rs = 1;
      while (r + rs < owner.length && same(owner[r + rs][c], [r, c])) rs++;
      out.push({ r, c, cs, rs });
    }),
  );
  return out;
}

/** 적어 둔 병합 값을 실제로 보이는 모양에 맞춰 정리 (가려진 칸의 병합 값은 지움) */
export function normalizeSpans(t: TableContent) {
  const owner = covering(t);
  t.rows.forEach((row) => row.cells.forEach((cell) => (delete cell.colSpan, delete cell.rowSpan)));
  for (const a of anchors(t, owner)) {
    const cell = t.rows[a.r].cells[a.c];
    if (a.cs > 1) cell.colSpan = a.cs;
    if (a.rs > 1) cell.rowSpan = a.rs;
  }
}

/** 칸이 가려졌으면 그 칸을 그리는 칸으로 */
export function ownerOf(t: TableContent, cell: Cell): Cell {
  const o = covering(t)[cell[0]]?.[cell[1]];
  return o ?? cell;
}

export function hasMerges(t: TableContent): boolean {
  return t.rows.some((row) => row.cells.some((c) => (c.colSpan ?? 1) > 1 || (c.rowSpan ?? 1) > 1));
}

/** 두 칸으로 만든 사각형을, 걸친 병합 칸이 다 들어가도록 넓힌다 */
export function rangeRect(t: TableContent, a: Cell, b: Cell): CellRect {
  const rect = {
    r0: Math.min(a[0], b[0]),
    c0: Math.min(a[1], b[1]),
    r1: Math.max(a[0], b[0]),
    c1: Math.max(a[1], b[1]),
  };
  const list = anchors(t);
  for (let changed = true; changed; ) {
    changed = false;
    for (const x of list) {
      const hit = x.r <= rect.r1 && x.r + x.rs - 1 >= rect.r0 && x.c <= rect.c1 && x.c + x.cs - 1 >= rect.c0;
      if (!hit) continue;
      const n = {
        r0: Math.min(rect.r0, x.r),
        c0: Math.min(rect.c0, x.c),
        r1: Math.max(rect.r1, x.r + x.rs - 1),
        c1: Math.max(rect.c1, x.c + x.cs - 1),
      };
      if (n.r0 !== rect.r0 || n.c0 !== rect.c0 || n.r1 !== rect.r1 || n.c1 !== rect.c1) {
        Object.assign(rect, n);
        changed = true;
      }
    }
  }
  return rect;
}

/** 사각형 안의 보이는 칸 */
export function anchorsIn(t: TableContent, rect: CellRect) {
  return anchors(t).filter((x) => x.r >= rect.r0 && x.r <= rect.r1 && x.c >= rect.c0 && x.c <= rect.c1);
}

/** 사각형을 한 칸으로 합친다. 글자는 줄을 바꿔 이어 붙인다 */
export function mergeCells(t: TableContent, rect: CellRect): boolean {
  const list = anchorsIn(t, rect);
  if (list.length < 2) return false;
  const texts = list.map((x) => t.rows[x.r].cells[x.c].text).filter((s) => s.trim() !== "");
  for (const x of list) {
    const cell = t.rows[x.r].cells[x.c];
    delete cell.colSpan;
    delete cell.rowSpan;
    if (x.r !== rect.r0 || x.c !== rect.c0) cell.text = "";
  }
  const top = t.rows[rect.r0].cells[rect.c0];
  top.text = texts.join("\n");
  top.colSpan = rect.c1 - rect.c0 + 1;
  top.rowSpan = rect.r1 - rect.r0 + 1;
  normalizeSpans(t);
  return true;
}

/** n 을 k 묶음으로 (앞쪽이 하나씩 더 큼) */
function groups(n: number, k: number): number[] {
  const base = Math.floor(n / k);
  return Array.from({ length: k }, (_, i) => base + (i < n % k ? 1 : 0));
}

const styleOf = (cell: TableCell): TableCell => {
  const { text: _t, colSpan: _c, rowSpan: _r, ...rest } = cell;
  void _t;
  void _c;
  void _r;
  return { ...rest, text: "" };
};

export const SPLIT_MAX = 20;

/**
 * (r, c) 칸을 cols×rows 칸으로 나눈다. 병합된 칸이면 그 안에서 나누고, 모자라면
 * 마지막 열·행을 쪼개 새 열·행을 만든다 (다른 행·열의 칸은 그만큼 병합해 모양을 지킨다).
 */
export function splitCell(t: TableContent, cell: Cell, cols: number, rows: number, max = 60): boolean {
  cols = Math.max(1, Math.min(SPLIT_MAX, Math.floor(cols)));
  rows = Math.max(1, Math.min(SPLIT_MAX, Math.floor(rows)));
  normalizeSpans(t);
  const [r, c] = ownerOf(t, cell);
  let [cs, rs] = rawSpan(t, r, c);
  if (cols === 1 && rows === 1 && cs === 1 && rs === 1) return false;
  const extraC = Math.max(0, cols - cs);
  const extraR = Math.max(0, rows - rs);
  if (t.columns.length + extraC > max || t.rows.length + extraR > max) return false;
  const base = t.rows[r].cells[c];

  if (extraC) {
    const last = c + cs - 1;
    const owner = covering(t);
    const grow = new Set<string>();
    owner.forEach((row) => grow.add(String(row[last])));
    const w = t.columns[last] / (extraC + 1);
    t.columns.splice(last, 1, ...Array(extraC + 1).fill(w));
    t.rows.forEach((row) => row.cells.splice(last + 1, 0, ...Array.from({ length: extraC }, () => styleOf(row.cells[last]))));
    for (const key of grow) {
      const [ar, ac] = key.split(",").map(Number);
      const a = t.rows[ar].cells[ac];
      a.colSpan = (a.colSpan ?? 1) + extraC;
    }
    cs += extraC;
  }
  if (extraR) {
    const last = r + rs - 1;
    const owner = covering(t);
    const grow = new Set<string>(owner[last].map(String));
    const h = t.rows[last].height / (extraR + 1);
    t.rows[last].height = h;
    const add = Array.from({ length: extraR }, () => ({
      height: h,
      cells: t.rows[last].cells.map(styleOf),
    }));
    t.rows.splice(last + 1, 0, ...add);
    for (const key of grow) {
      const [ar, ac] = key.split(",").map(Number);
      const a = t.rows[ar].cells[ac];
      a.rowSpan = (a.rowSpan ?? 1) + extraR;
    }
    rs += extraR;
  }

  const gw = groups(cs, cols);
  const gh = groups(rs, rows);
  let rr = r;
  gh.forEach((h, gi) => {
    let cc = c;
    gw.forEach((w, gj) => {
      const target = t.rows[rr].cells[cc];
      if (gi !== 0 || gj !== 0) Object.assign(target, styleOf(base));
      delete target.colSpan;
      delete target.rowSpan;
      if (w > 1) target.colSpan = w;
      if (h > 1) target.rowSpan = h;
      cc += w;
    });
    rr += h;
  });
  normalizeSpans(t);
  return true;
}

/** 행을 at 자리에 넣는다. 그 자리를 걸치는 병합 칸은 한 행 늘린다 */
export function insertRow(t: TableContent, at: number, height: number, makeCell: () => TableCell) {
  normalizeSpans(t);
  const list = anchors(t);
  t.rows.splice(at, 0, {
    height,
    cells: Array.from({ length: t.columns.length }, makeCell),
  });
  for (const x of list) if (x.r < at && x.r + x.rs > at) t.rows[x.r].cells[x.c].rowSpan = x.rs + 1;
  normalizeSpans(t);
}

/** 열을 at 자리에 넣는다. 그 자리를 걸치는 병합 칸은 한 열 늘린다 */
export function insertCol(t: TableContent, at: number, width: number, makeCell: () => TableCell) {
  normalizeSpans(t);
  const list = anchors(t);
  t.columns.splice(at, 0, width);
  t.rows.forEach((row) => row.cells.splice(at, 0, makeCell()));
  for (const x of list) if (x.c < at && x.c + x.cs > at) t.rows[x.r].cells[x.c].colSpan = x.cs + 1;
  normalizeSpans(t);
}

/** r 행을 지운다. 걸친 병합 칸은 한 행 줄이고, 그 행에서 시작한 병합 칸은 아래 칸으로 옮긴다 */
export function deleteRow(t: TableContent, r: number) {
  if (t.rows.length < 2) return;
  normalizeSpans(t);
  for (const x of anchors(t)) {
    if (x.rs < 2 || r < x.r || r > x.r + x.rs - 1) continue;
    if (x.r === r) {
      const moved = { ...t.rows[r].cells[x.c] };
      if (x.rs - 1 > 1) moved.rowSpan = x.rs - 1;
      else delete moved.rowSpan;
      t.rows[r + 1].cells[x.c] = moved;
    } else t.rows[x.r].cells[x.c].rowSpan = x.rs - 1;
  }
  t.rows.splice(r, 1);
  normalizeSpans(t);
}

/** c 열을 지운다 (deleteRow 와 같은 규칙) */
export function deleteCol(t: TableContent, c: number) {
  if (t.columns.length < 2) return;
  normalizeSpans(t);
  for (const x of anchors(t)) {
    if (x.cs < 2 || c < x.c || c > x.c + x.cs - 1) continue;
    if (x.c === c) {
      const moved = { ...t.rows[x.r].cells[c] };
      if (x.cs - 1 > 1) moved.colSpan = x.cs - 1;
      else delete moved.colSpan;
      t.rows[x.r].cells[c + 1] = moved;
    } else t.rows[x.r].cells[x.c].colSpan = x.cs - 1;
  }
  t.columns.splice(c, 1);
  t.rows.forEach((row) => row.cells.splice(c, 1));
  normalizeSpans(t);
}
