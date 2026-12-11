import { useMemo, useState } from "react";
import { useEditor } from "../editor/store.ts";
import { splitCode } from "../editor/web.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 코드 보기 창 (프론트엔드 모드): 선택한 개체(없으면 현재 슬라이드)를 내보낸 웹의 HTML·CSS 로 보여 준다.
 * 웹사이트(.zip) 내보내기와 같은 방식으로 인라인 스타일을 CSS 규칙으로 옮겨 보여 준다. 읽기 전용.
 */
function CodePane() {
  const slideHtml = useEditor((s) => (s.currentSlideId ? s.slideHtml[s.currentSlideId] : "")) ?? "";
  const selection = useEditor((s) => s.selection);
  const stylesheet = useEditor((s) => s.doc?.stylesheet ?? "");
  const [tab, setTab] = useState<"html" | "css">("html");
  const [copied, setCopied] = useState(false);
  const code = useMemo(() => splitCode(slideHtml, selection, selection.length ? "" : stylesheet), [slideHtml, selection, stylesheet]);
  const text = tab === "html" ? code.html : code.css;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="bg-pane web-pane">
      <div className="code-tabs" role="tablist">
        {(["html", "css"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`code-tab${tab === t ? " active" : ""}`} onClick={() => setTab(t)}>
            {t.toUpperCase()}
          </button>
        ))}
        <span className="bg-muted code-scope">{selection.length ? `선택한 개체 ${selection.length}개` : "현재 슬라이드"}</span>
        <button type="button" className="fmt-btn" disabled={!text} onClick={() => void copy()}>
          {copied ? "복사했어요" : "복사"}
        </button>
      </div>
      <pre className="code-view">{text || "(비어 있음)"}</pre>
    </div>
  );
}

const pane: PaneDef = { id: "code", title: "코드 보기", Component: CodePane, width: 380, level: "frontend" };
export default pane;
