import { useEffect, useState } from "react";
import { editor, useSelectedElements } from "../editor/store.ts";
import { isWebName } from "../editor/web.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 요소 속성 창 (고급 모드): 선택한 개체의 HTML id·클래스·CSS.
 * 내보낸 웹에서 id 는 `id="…"`, 클래스는 class 끝, CSS 는 인라인 스타일 맨 끝(zip 에선 css/style.css)에 들어간다.
 */
function WebPane() {
  const els = useSelectedElements();
  const el = els.length === 1 ? els[0] : null;
  const [htmlId, setHtmlId] = useState("");
  const [classes, setClasses] = useState("");
  const [css, setCss] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHtmlId(el?.web?.htmlId ?? "");
    setClasses((el?.web?.classes ?? []).join(" "));
    setCss(el?.web?.css ?? "");
    setError(null);
  }, [el?.id, el?.web]);

  if (!el) {
    return <div className="bg-pane bg-muted">{els.length > 1 ? "개체를 하나만 선택하세요." : "개체를 선택하면 HTML id·클래스·CSS 를 정할 수 있습니다."}</div>;
  }

  const idBad = htmlId.trim() !== "" && !isWebName(htmlId.trim());
  const badClass = classes.split(/\s+/).find((c) => c && (!isWebName(c) || c.startsWith("sf-")));
  const dirty = htmlId !== (el.web?.htmlId ?? "") || classes !== (el.web?.classes ?? []).join(" ") || css !== (el.web?.css ?? "");

  const save = async () => {
    setError(null);
    const ok = await editor().apply({
      type: "setWebProps",
      elementId: el.id,
      web: { ...el.web, htmlId: htmlId.trim(), classes: classes.split(/\s+/).filter(Boolean), css: css.trim() },
    });
    if (!ok) setError(editor().error ?? "저장하지 못했어요");
  };

  return (
    <div className="bg-pane web-pane">
      <fieldset className="bg-kinds">
        <legend>HTML</legend>
        <label className="web-field">
          <span>id</span>
          <input value={htmlId} placeholder="예: hero" spellCheck={false} onChange={(e) => setHtmlId(e.target.value)} aria-invalid={idBad} />
        </label>
        {idBad && <span className="web-err">영문자로 시작하고 영문·숫자·-·_ 만 쓸 수 있어요.</span>}
        <label className="web-field">
          <span>클래스</span>
          <input value={classes} placeholder="예: card is-primary" spellCheck={false} onChange={(e) => setClasses(e.target.value)} aria-invalid={!!badClass} />
        </label>
        {badClass && <span className="web-err">쓸 수 없는 클래스: {badClass} (sf- 로 시작하는 이름은 SlideFlow 가 씁니다)</span>}
      </fieldset>
      <fieldset className="bg-kinds">
        <legend>이 요소의 CSS</legend>
        <textarea
          className="code-input"
          rows={8}
          value={css}
          spellCheck={false}
          placeholder={"border-radius: 12px;\ncursor: pointer;"}
          onChange={(e) => setCss(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save();
            e.stopPropagation();
          }}
        />
        <span className="bg-muted">요소 상자에 바로 적용됩니다. 같은 속성은 서식 창의 값을 덮어씁니다.</span>
      </fieldset>
      <div className="bg-row">
        <button type="button" className="fmt-btn" disabled={!dirty || idBad || !!badClass} onClick={() => void save()}>
          적용 (Ctrl+Enter)
        </button>
        {error && <span className="web-err" role="alert">{error}</span>}
      </div>
    </div>
  );
}

const pane: PaneDef = { id: "web", title: "요소 속성", Component: WebPane, width: 300, level: "advanced" };
export default pane;
