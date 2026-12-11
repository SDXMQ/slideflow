import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Bold,
  Columns3,
  Italic,
  PaintBucket,
  Palette,
  Rows3,
  SquareDashed,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
  Type,
} from "lucide-react";
import { useState } from "react";
import { selectedObject, editTable, currentCell, currentRange, tableOp, useSelectedObject, useTableEdit } from "../../editor/objects.ts";
import { anchorsIn, mergeCells, splitCell, SPLIT_MAX } from "../../editor/tableSpans.ts";
import { useEditor } from "../../editor/store.ts";
import type { TableCell, TableContent, TextAlign } from "../../model.ts";
import { ColorDropdown, RibbonButton, RibbonDropdown, RibbonGroup, RibbonNumber, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 상황별 탭 "표": 표 하나를 고르면 보인다. 칸 명령은 편집 중인 칸(없으면 마지막 칸) 기준 */
function TableTab() {
  const el = useSelectedObject("table");
  const themeColors = useEditor((s) => s.doc?.theme.colors);
  useTableEdit((s) => s.cell);
  useTableEdit((s) => s.rangeFrom);
  const editing = useTableEdit((s) => !!el && s.elementId === el.id);
  if (!el) return null;
  const t = el.content;
  const [r, c] = currentCell(t);
  const cell = t.rows[r]?.cells[c];
  const accent = t.accent ?? themeColors?.[1] ?? "#2563eb";

  const toggle = (k: "headerRow" | "bandedRows" | "firstColumn") => editTable((x) => (x[k] = !x[k]));
  const op = (o: Parameters<typeof tableOp>[1]) => editTable((x) => tableOp(x, o));
  /** 고른 칸들 (선택만 하고 편집 중이 아니면 모든 칸) */
  const cells = (x: TableContent): TableCell[] => {
    const editing = useTableEdit.getState().elementId === el.id;
    if (!editing) return x.rows.flatMap((row) => row.cells);
    return anchorsIn(x, currentRange(x)).map((a) => x.rows[a.r].cells[a.c]);
  };
  const setCells = (fn: (cell: TableCell) => void) => editTable((x) => cells(x).forEach(fn));
  const multi = editing && anchorsIn(t, currentRange(t)).length > 1;
  const scope = editing ? (multi ? "고른 칸" : "현재 칸") : "모든 칸";
  const span = cell && ((cell.colSpan ?? 1) > 1 || (cell.rowSpan ?? 1) > 1);
  const merge = () =>
    editTable((x) => {
      const rect = currentRange(x);
      if (mergeCells(x, rect)) useTableEdit.getState().setCell([rect.r0, rect.c0]);
    });

  return (
    <>
      <RibbonGroup label="표 스타일 옵션" advanced>
        <RibbonStack>
          <RibbonButton icon={Rows3} label="머리글 행" active={t.headerRow} onClick={() => toggle("headerRow")} />
          <RibbonButton icon={SquareDashed} label="줄무늬 행" active={t.bandedRows} onClick={() => toggle("bandedRows")} />
          <RibbonButton icon={Columns3} label="첫째 열" active={t.firstColumn} onClick={() => toggle("firstColumn")} />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="표 스타일">
        <ColorDropdown
          size="large"
          icon={Palette}
          label="강조색"
          color={accent}
          themeColors={themeColors}
          onPick={(col) => editTable((x) => (x.accent = col))}
        />
        <ColorDropdown
          size="large"
          icon={SquareDashed}
          label="테두리"
          color={t.borderColor ?? "#d1d5db"}
          themeColors={themeColors}
          allowNone
          noneLabel="기본 테두리"
          onPick={(col) => editTable((x) => (x.borderColor = col))}
        />
      </RibbonGroup>

      <RibbonGroup label="행 및 열">
        <RibbonStack>
          <RibbonButton icon={ArrowUpToLine} label="위에 행 삽입" onClick={() => op("rowAbove")} />
          <RibbonButton icon={ArrowDownToLine} label="아래에 행 삽입" onClick={() => op("rowBelow")} />
          <RibbonButton icon={Trash2} label="행 삭제" disabled={t.rows.length < 2} onClick={() => op("delRow")} />
        </RibbonStack>
        <RibbonStack>
          <RibbonButton icon={ArrowLeftToLine} label="왼쪽에 열 삽입" onClick={() => op("colLeft")} />
          <RibbonButton icon={ArrowRightToLine} label="오른쪽에 열 삽입" onClick={() => op("colRight")} />
          <RibbonButton icon={Trash2} label="열 삭제" disabled={t.columns.length < 2} onClick={() => op("delCol")} />
        </RibbonStack>
        <RibbonStack>
          <RibbonButton icon={TableCellsMerge} label="셀 병합" disabled={!multi} title="고른 칸을 한 칸으로 합칩니다 (Shift+클릭이나 끌어서 여러 칸 고르기)" onClick={merge} />
          <RibbonDropdown icon={TableCellsSplit} label="셀 분할" disabled={!editing}>
            {(close) => <SplitForm cols={span ? (cell?.colSpan ?? 1) : 2} rows={span ? (cell?.rowSpan ?? 1) : 1} onSplit={(cols, rows) => (close(), editTable((x) => splitCell(x, [r, c], cols, rows)))} />}
          </RibbonDropdown>
        </RibbonStack>
        <RibbonStack>
          <RibbonButton icon={Columns3} label="열 너비를 같게" onClick={() => editTable((x) => (x.columns = x.columns.map(() => 1)))} />
          <RibbonButton icon={Rows3} label="행 높이를 같게" onClick={() => editTable((x) => x.rows.forEach((row) => (row.height = 1)))} />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label={`글꼴 (${scope})`}>
        <RibbonStack>
          <RibbonNumber label="크기" value={t.fontSize} min={8} max={120} onCommit={(v) => editTable((x) => (x.fontSize = v))} suffix="px" />
          <div className="rb-row">
            <RibbonButton size="icon" icon={Bold} label="굵게" active={!!cell?.bold} onClick={() => setCells((x) => (x.bold = !cell?.bold))} />
            <RibbonButton size="icon" icon={Italic} label="기울임꼴" active={!!cell?.italic} onClick={() => setCells((x) => (x.italic = !cell?.italic))} />
            {(
              [
                ["left", AlignLeft, "왼쪽 맞춤"],
                ["center", AlignCenter, "가운데 맞춤"],
                ["right", AlignRight, "오른쪽 맞춤"],
              ] as const
            ).map(([a, Icon, label]) => (
              <RibbonButton key={a} size="icon" icon={Icon} label={label} active={cell?.align === a} onClick={() => setCells((x) => (x.align = a as TextAlign))} />
            ))}
          </div>
        </RibbonStack>
        <ColorDropdown
          icon={Type}
          label="글자색"
          color={cell?.color ?? t.textColor ?? "#1f2937"}
          themeColors={themeColors}
          allowNone
          noneLabel="자동"
          onPick={(col) => setCells((x) => (x.color = col))}
        />
        <ColorDropdown
          icon={PaintBucket}
          label="칸 채우기"
          color={cell?.fill ?? "#ffffff"}
          themeColors={themeColors}
          allowNone
          noneLabel="자동 (스타일 따름)"
          onPick={(col) => setCells((x) => (x.fill = col))}
        />
      </RibbonGroup>
    </>
  );
}

/** 셀 분할: 열 수·행 수 */
function SplitForm({ cols: c0, rows: r0, onSplit }: { cols: number; rows: number; onSplit: (cols: number, rows: number) => void }) {
  const [cols, setCols] = useState(c0);
  const [rows, setRows] = useState(r0);
  return (
    <div className="tbl-split-form">
      <RibbonNumber label="열 수" value={cols} min={1} max={SPLIT_MAX} onCommit={setCols} />
      <RibbonNumber label="행 수" value={rows} min={1} max={SPLIT_MAX} onCommit={setRows} />
      <button type="button" className="fmt-btn" disabled={cols * rows < 2 && c0 * r0 < 2} onClick={() => onSplit(cols, rows)}>
        나누기
      </button>
    </div>
  );
}

const tab: RibbonTabDef = {
  id: "table",
  label: "표",
  order: 100,
  Component: TableTab,
  visible: () => selectedObject("table") !== null,
};
export default tab;
