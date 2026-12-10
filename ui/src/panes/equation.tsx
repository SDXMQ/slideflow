import { useEffect, useRef, useState } from "react";
import { EQUATION_PRESETS, EQUATION_SNIPPETS, useObjectDraft } from "../editor/objects.ts";
import type { TextAlign } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ColorField } from "./background.tsx";
import type { PaneDef } from "./registry.ts";

/**
 * 수식 창: LaTeX 입력과 서식 단추. 슬라이드의 수식이 입력하는 대로 바뀐다 (미리보기 = 캔버스).
 * 단추는 커서 자리에 LaTeX 조각을 넣고 빈 칸 안으로 커서를 옮긴다.
 */
function EquationPane() {
  const { el, draft: e, update } = useObjectDraft("equation");
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    if (e) setText((cur) => (cur === e.latex ? cur : e.latex));
  }, [e, el?.id]);

  if (!e) return <div className="bg-pane bg-muted">수식을 선택하면 고칠 수 있습니다. 삽입 탭의 수식에서 새로 만들 수 있습니다.</div>;

  const setLatex = (t: string) => {
    setText(t);
    update((x) => (x.latex = t));
  };

  const insert = (snippet: string, caret?: number) => {
    const ta = areaRef.current;
    const a = ta?.selectionStart ?? text.length;
    const b = ta?.selectionEnd ?? text.length;
    setLatex(text.slice(0, a) + snippet + text.slice(b));
    const pos = a + (caret ?? snippet.length);
    requestAnimationFrame(() => {
      const t = areaRef.current;
      if (!t) return;
      t.focus();
      t.selectionStart = t.selectionEnd = pos;
    });
  };

  return (
    <div className="bg-pane eq-pane">
      <fieldset className="bg-kinds">
        <legend>LaTeX</legend>
        <textarea
          ref={areaRef}
          className="dg-outline eq-input"
          value={text}
          rows={5}
          spellCheck={false}
          placeholder="예: E = mc^2"
          onChange={(ev) => setLatex(ev.target.value)}
        />
        <p className="bg-muted chart-hint">모르는 명령은 슬라이드에 빨간 글자로 보입니다.</p>
      </fieldset>

      {EQUATION_SNIPPETS.map((g) => (
        <fieldset key={g.group} className="bg-kinds">
          <legend>{g.group}</legend>
          <div className={g.group === "구조" ? "eq-snips eq-snips-wide" : "eq-snips"}>
            {g.items.map(([label, snippet, caret]) => (
              <button key={label} type="button" className="fmt-btn" title={snippet} onClick={() => insert(snippet, caret)}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      ))}

      <fieldset className="bg-kinds">
        <legend>자주 쓰는 수식</legend>
        <select value="" onChange={(ev) => ev.target.value && setLatex(ev.target.value)}>
          <option value="">골라서 바꾸기…</option>
          {EQUATION_PRESETS.map(([name, latex]) => (
            <option key={name} value={latex}>
              {name}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>서식</legend>
        <RibbonNumber label="글자 크기" value={e.fontSize} min={6} max={300} suffix="px" onCommit={(v) => update((x) => (x.fontSize = v), true)} />
        <div className="bg-row">
          <span>글자색</span>
          <ColorField value={e.color ?? "#111827"} onCommit={(c) => update((x) => (x.color = c), true)} />
        </div>
        <label className="bg-row">
          <span>정렬</span>
          <select value={e.align} onChange={(ev) => update((x) => (x.align = ev.target.value as TextAlign), true)}>
            <option value="left">왼쪽</option>
            <option value="center">가운데</option>
            <option value="right">오른쪽</option>
          </select>
        </label>
      </fieldset>
    </div>
  );
}

const pane: PaneDef = { id: "equation", title: "수식", Component: EquationPane, width: 320 };
export default pane;
