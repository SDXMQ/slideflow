import test from "node:test";
import assert from "node:assert/strict";
import type { TableCell, TableContent } from "../model.ts";
import { covering, deleteCol, deleteRow, insertCol, insertRow, mergeCells, splitCell } from "./tableSpans.ts";

const cell = (text = ""): TableCell => ({ text, align: "left" });

function makeTable(rows: number, cols: number): TableContent {
  return {
    columns: Array(cols).fill(1),
    rows: Array.from({ length: rows }, (_, r) => ({
      height: 1,
      cells: Array.from({ length: cols }, (_, c) => cell(`${r},${c}`)),
    })),
    headerRow: true,
    bandedRows: false,
    firstColumn: false,
    fontSize: 18,
  };
}

test("mergeCells and covering compute span ownership and text concatenation", () => {
  const t = makeTable(3, 3);
  assert.equal(mergeCells(t, { r0: 0, c0: 0, r1: 1, c1: 1 }), true);
  assert.equal(t.rows[0].cells[0].colSpan, 2);
  assert.equal(t.rows[0].cells[0].rowSpan, 2);
  assert.equal(t.rows[0].cells[0].text, "0,0\n0,1\n1,0\n1,1");

  const cov = covering(t);
  assert.deepEqual(cov[0][0], [0, 0]);
  assert.deepEqual(cov[1][1], [0, 0]);
  assert.deepEqual(cov[2][2], [2, 2]);
});

test("splitCell, insertRow/Col, and deleteRow/Col keep spans consistent", () => {
  const t = makeTable(2, 2);
  mergeCells(t, { r0: 0, c0: 0, r1: 0, c1: 1 });
  assert.equal(splitCell(t, [0, 0], 2, 1), true);
  assert.equal(t.rows[0].cells[0].colSpan, undefined);

  // 병합된 셀을 가로지르는 행 삽입·삭제
  mergeCells(t, { r0: 0, c0: 0, r1: 1, c1: 0 });
  insertRow(t, 1, 1, () => cell("new"));
  assert.equal(t.rows.length, 3);
  assert.equal(t.rows[0].cells[0].rowSpan, 3);

  insertCol(t, 1, 1, () => cell("c"));
  assert.equal(t.columns.length, 3);

  deleteRow(t, 0);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows[0].cells[0].rowSpan, 2);

  deleteCol(t, 1);
  assert.equal(t.columns.length, 2);
});
