import { useEffect, useState } from "react";
import { editor, useEditor } from "../editor/store.ts";
import type { PaneDef } from "./registry.ts";

const EXAMPLE = `// 인터랙션 창의 "스크립트 함수 실행" 동작이 부르는 함수
SlideFlow.on("openMenu", function (el, info) {
  el.classList.toggle("is-open");
});

// 슬라이드가 바뀔 때
document.addEventListener("sf:slidechange", function (e) {
  console.log("지금 슬라이드", e.detail);
});`;

/**
 * 스크립트 창 (프론트엔드 모드): 문서의 사용자 JS.
 * 편집 화면과 앱 슬라이드 쇼에서는 실행하지 않는다. 웹사이트(.zip) 내보내기에서는 js/app.js,
 * 단일 HTML 에서는 런타임 다음 <script> 로 들어간다.
 */
function ScriptPane() {
  const saved = useEditor((s) => s.doc?.script ?? "");
  const [text, setText] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(saved), [saved]);
  const dirty = text !== saved;

  const save = async () => {
    setError(null);
    if (!(await editor().apply({ type: "setScript", script: text }))) setError(editor().error ?? "저장하지 못했어요");
  };

  return (
    <div className="bg-pane web-pane">
      <p className="bg-muted">
        내보낸 웹사이트의 <code>js/app.js</code> 가 됩니다. 편집 화면에서는 실행되지 않아요. 개체를 누를 때 부를 함수는{" "}
        <code>SlideFlow.on("이름", fn)</code> 으로 등록하고, 인터랙션 창에서 "스크립트 함수 실행"을 고릅니다.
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

const pane: PaneDef = { id: "script", title: "스크립트", Component: ScriptPane, width: 360, level: "frontend" };
export default pane;
