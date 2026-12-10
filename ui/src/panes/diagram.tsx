import { useEffect, useRef, useState } from "react";
import { DIAGRAM_LAYOUTS, diagramToOutline, outlineToDiagram, useObjectDraft } from "../editor/objects.ts";
import { useEditor } from "../editor/store.ts";
import type { DiagramLayout, DiagramPalette } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ColorField } from "./background.tsx";
import type { PaneDef } from "./registry.ts";

/**
 * 다이어그램 창: 레이아웃·색 고르기와 텍스트 창(개요). 한 줄이 한 항목이고
 * Tab 으로 들여쓰면 아래 단계(하위 항목·조직도의 부하)가 된다.
 */
function DiagramPane() {
  const { el, draft: d, update } = useObjectDraft("diagram");
  const themeColors = useEditor((s) => s.doc?.theme.colors);
  const [text, setText] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);

  // 다른 다이어그램을 고르거나 밖에서 바뀌면(Undo 등) 글을 다시 맞춘다
  useEffect(() => {
    if (!d) return;
    setText((cur) => (JSON.stringify(outlineToDiagram(cur)) === JSON.stringify(d.items) ? cur : diagramToOutline(d.items)));
  }, [d, el?.id]);

  if (!d) return <div className="bg-pane bg-muted">다이어그램을 선택하면 글과 모양을 고칠 수 있습니다. 삽입 탭의 다이어그램에서 새로 만들 수 있습니다.</div>;

  const setOutline = (t: string) => {
    setText(t);
    const items = outlineToDiagram(t);
    if (items.length) update((x) => (x.items = items));
  };

  /** Tab / Shift+Tab: 고른 줄들을 들여쓰기·내어쓰기 */
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    const ta = e.currentTarget;
    const { selectionStart: a, selectionEnd: b, value } = ta;
    const lineStart = value.lastIndexOf("\n", a - 1) + 1;
    const lineEnd = value.indexOf("\n", b) === -1 ? value.length : value.indexOf("\n", b);
    const lines = value.slice(lineStart, lineEnd).split("\n");
    const changed = lines.map((l) => (e.shiftKey ? l.replace(/^(\t| {1,2})/, "") : "\t" + l));
    const next = value.slice(0, lineStart) + changed.join("\n") + value.slice(lineEnd);
    setOutline(next);
    const delta = changed[0].length - lines[0].length;
    requestAnimationFrame(() => {
      const t = areaRef.current;
      if (!t) return;
      t.selectionStart = Math.max(lineStart, a + delta);
      t.selectionEnd = b + (next.length - value.length);
    });
  };

  return (
    <div className="bg-pane dg-pane">
      <fieldset className="bg-kinds">
        <legend>레이아웃</legend>
        <div className="dg-layouts">
          {DIAGRAM_LAYOUTS.map((l) => (
            <button
              key={l.layout}
              type="button"
              className={`fmt-btn${d.layout === l.layout ? " is-on" : ""}`}
              onClick={() => update((x) => (x.layout = l.layout as DiagramLayout), true)}
            >
              {l.name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>텍스트</legend>
        <p className="bg-muted chart-hint">한 줄에 한 항목. Tab 으로 들여쓰면 아래 단계가 됩니다.</p>
        <textarea
          ref={areaRef}
          className="dg-outline"
          value={text}
          rows={10}
          spellCheck={false}
          onChange={(e) => setOutline(e.target.value)}
          onKeyDown={onKey}
        />
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>색과 글꼴</legend>
        <label className="bg-row">
          <span>색 구성</span>
          <select value={d.palette} onChange={(e) => update((x) => (x.palette = e.target.value as DiagramPalette), true)}>
            <option value="accent">한 가지 색</option>
            <option value="gradient">점점 밝게</option>
            <option value="colorful">여러 색</option>
            <option value="outline">윤곽선</option>
          </select>
        </label>
        <div className="bg-row">
          <span>기본색</span>
          <ColorField value={d.color ?? themeColors?.[1] ?? "#2563eb"} onCommit={(c) => update((x) => (x.color = c), true)} />
          <div className="bg-swatches">
            {themeColors?.slice(1).map((c, i) => (
              <button key={i} type="button" className="swatch" style={{ background: c }} title={c} onClick={() => update((x) => (x.color = c), true)} />
            ))}
          </div>
        </div>
        <label>
          <input
            type="checkbox"
            checked={d.fontSize == null}
            onChange={(e) => update((x) => (x.fontSize = e.target.checked ? null : 32), true)}
          />{" "}
          글자 크기 자동
        </label>
        {d.fontSize != null && (
          <RibbonNumber label="글자 크기" value={d.fontSize} min={4} max={200} suffix="px" onCommit={(v) => update((x) => (x.fontSize = v), true)} />
        )}
      </fieldset>
    </div>
  );
}

const pane: PaneDef = { id: "diagram", title: "다이어그램", Component: DiagramPane, width: 320 };
export default pane;
