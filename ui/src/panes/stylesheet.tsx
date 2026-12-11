import { useEffect, useState } from "react";
import { editor, useEditor } from "../editor/store.ts";
import type { PaneDef } from "./registry.ts";

const EXAMPLE = `.card {
  border-radius: 16px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.15);
}
#hero:hover {
  transform: scale(1.03);
}`;

/**
 * 문서 스타일시트 창 (프론트엔드 모드): 문서 전체에 적용할 CSS.
 * 편집 화면에는 슬라이드 안으로만 적용되고, 내보낸 HTML 에는 <style> 끝, zip 에는 css/style.css 끝에 들어간다.
 */
function StylesheetPane() {
  const saved = useEditor((s) => s.doc?.stylesheet ?? "");
  const [text, setText] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(saved), [saved]);
  const dirty = text !== saved;

  const save = async () => {
    setError(null);
    if (!(await editor().apply({ type: "setStylesheet", stylesheet: text }))) setError(editor().error ?? "저장하지 못했어요");
  };

  return (
    <div className="bg-pane web-pane">
      <p className="bg-muted">
        개체에 요소 속성 창에서 클래스나 id 를 붙인 뒤, 여기서 <code>.클래스</code> 나 <code>#id</code> 로 꾸밀 수 있어요. 개체의 모양은{" "}
        <code>.sf-el</code>, 슬라이드는 <code>.sf-slide</code> 입니다.
      </p>
      <textarea
        className="code-input code-input-tall"
        value={text}
        spellCheck={false}
        placeholder={EXAMPLE}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save();
          if (e.key === "Tab" && !e.shiftKey) {
            e.preventDefault();
            const t = e.currentTarget;
            const { selectionStart: a, selectionEnd: b } = t;
            setText(text.slice(0, a) + "  " + text.slice(b));
            requestAnimationFrame(() => t.setSelectionRange(a + 2, a + 2));
          }
          e.stopPropagation();
        }}
      />
      <div className="bg-row">
        <button type="button" className="fmt-btn" disabled={!dirty} onClick={() => void save()}>
          적용 (Ctrl+Enter)
        </button>
        <button type="button" className="fmt-btn" disabled={!dirty} onClick={() => setText(saved)}>
          되돌리기
        </button>
        {error && <span className="web-err" role="alert">{error}</span>}
      </div>
    </div>
  );
}

const pane: PaneDef = { id: "stylesheet", title: "스타일시트", Component: StylesheetPane, width: 340, level: "frontend" };
export default pane;
