import { Plus, X } from "lucide-react";
import { CHART_KINDS, parseChartTsv, parseNumber, useObjectDraft } from "../editor/objects.ts";
import { useEditor } from "../editor/store.ts";
import type { ChartKind, LegendPosition } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ColorField } from "./background.tsx";
import type { PaneDef } from "./registry.ts";

/**
 * 차트 데이터 창: 종류·제목·범례·값 표시, 그리고 데이터 표(항목 × 계열).
 * 엑셀·시트에서 복사한 범위를 표에 붙여 넣으면 데이터 전체가 바뀐다 (첫 행 = 계열, 첫 열 = 항목).
 */
function ChartPane() {
  const { draft: c, update } = useObjectDraft("chart");
  const themeColors = useEditor((s) => s.doc?.theme.colors);
  if (!c) return <div className="bg-pane bg-muted">차트를 선택하면 데이터를 고칠 수 있습니다. 삽입 탭의 차트에서 새로 만들 수 있습니다.</div>;
  const pie = c.kind === "pie" || c.kind === "doughnut";
  const series = pie ? c.series.slice(0, 1) : c.series;

  const onPaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text.includes("\t")) return;
    const parsed = parseChartTsv(text);
    if (!parsed) return;
    e.preventDefault();
    update((x) => {
      x.categories = parsed.categories;
      x.series = parsed.series.map((s, i) => ({ ...s, color: x.series[i]?.color }));
    }, true);
  };

  return (
    <div className="bg-pane chart-pane">
      <fieldset className="bg-kinds">
        <legend>차트</legend>
        <label className="bg-row">
          <span>종류</span>
          <select value={c.kind} onChange={(e) => update((x) => (x.kind = e.target.value as ChartKind), true)}>
            {CHART_KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.name}
              </option>
            ))}
          </select>
        </label>
        <label className="bg-row">
          <span>제목</span>
          <input type="text" value={c.title} placeholder="(제목 없음)" onChange={(e) => update((x) => (x.title = e.target.value))} />
        </label>
        <label className="bg-row">
          <span>범례</span>
          <select value={c.legend} onChange={(e) => update((x) => (x.legend = e.target.value as LegendPosition), true)}>
            <option value="bottom">아래</option>
            <option value="top">위</option>
            <option value="right">오른쪽</option>
            <option value="none">없음</option>
          </select>
        </label>
        <div className="fmt-grid">
          <label>
            <input type="checkbox" checked={c.dataLabels} onChange={(e) => update((x) => (x.dataLabels = e.target.checked), true)} /> 값 표시
          </label>
          <label>
            <input type="checkbox" checked={c.gridlines} disabled={pie} onChange={(e) => update((x) => (x.gridlines = e.target.checked), true)} /> 눈금선
          </label>
          <label>
            <input type="checkbox" checked={c.animate} onChange={(e) => update((x) => (x.animate = e.target.checked), true)} /> 등장 효과
          </label>
        </div>
        <RibbonNumber label="글자 크기" value={c.fontSize} min={8} max={96} suffix="px" onCommit={(v) => update((x) => (x.fontSize = v), true)} />
        <div className="bg-row">
          <span>글자색</span>
          <ColorField value={c.textColor ?? themeColors?.[0] ?? "#111827"} onCommit={(col) => update((x) => (x.textColor = col), true)} />
        </div>
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>데이터</legend>
        <p className="bg-muted chart-hint">엑셀 범위를 복사해 표 안에 붙여 넣으면 전체가 바뀝니다.{pie && " 원형·도넛은 첫 계열만 그립니다."}</p>
        <div className="chart-grid-wrap" onPaste={onPaste}>
          <table className="chart-grid">
            <thead>
              <tr>
                <th />
                {series.map((s, si) => (
                  <th key={si}>
                    <div className="chart-series-head">
                      {!pie && (
                        <input
                          type="color"
                          className="chart-color"
                          title="계열 색"
                          value={s.color ?? "#2563eb"}
                          onChange={(e) => update((x) => (x.series[si].color = e.target.value))}
                        />
                      )}
                      <input type="text" value={s.name} onChange={(e) => update((x) => (x.series[si].name = e.target.value))} />
                      {!pie && c.series.length > 1 && (
                        <button type="button" className="chart-x" title="계열 삭제" onClick={() => update((x) => x.series.splice(si, 1), true)}>
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  </th>
                ))}
                {!pie && (
                  <th>
                    <button
                      type="button"
                      className="chart-x"
                      title="계열 추가"
                      onClick={() =>
                        update((x) => x.series.push({ name: `계열 ${x.series.length + 1}`, values: x.categories.map(() => null) }), true)
                      }
                    >
                      <Plus size={14} />
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {c.categories.map((cat, i) => (
                <tr key={i}>
                  <th>
                    <input type="text" value={cat} onChange={(e) => update((x) => (x.categories[i] = e.target.value))} />
                  </th>
                  {series.map((s, si) => (
                    <td key={si}>
                      <NumberCell value={s.values[i]} onChange={(v) => update((x) => (x.series[si].values[i] = v))} />
                    </td>
                  ))}
                  <td>
                    {c.categories.length > 1 && (
                      <button
                        type="button"
                        className="chart-x"
                        title="항목 삭제"
                        onClick={() =>
                          update((x) => {
                            x.categories.splice(i, 1);
                            x.series.forEach((s) => s.values.splice(i, 1));
                          }, true)
                        }
                      >
                        <X size={12} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className="fmt-btn"
          onClick={() =>
            update((x) => {
              x.categories.push(`항목 ${x.categories.length + 1}`);
              x.series.forEach((s) => s.values.push(null));
            }, true)
          }
        >
          항목 추가
        </button>
      </fieldset>
    </div>
  );
}

/** 숫자 칸: 입력 중에는 글자 그대로 두고 숫자로 읽히면 반영 (빈 칸 = 값 없음) */
function NumberCell({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <input
      type="text"
      inputMode="decimal"
      defaultValue={value ?? ""}
      key={String(value)}
      onBlur={(e) => {
        const v = parseNumber(e.target.value);
        if (v !== value) onChange(v);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

const pane: PaneDef = { id: "chart", title: "차트 데이터", Component: ChartPane, width: 360 };
export default pane;
