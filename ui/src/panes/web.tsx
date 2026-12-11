import { useEffect, useState } from "react";
import { editor, useSelectedElements } from "../editor/store.ts";
import { isWebName } from "../editor/web.ts";
import type { PaneDef } from "./registry.ts";

type StateKind = "hover" | "active";
const STATES: { kind: StateKind; label: string; example: string }[] = [
  { kind: "hover", label: "마우스 올림", example: "transform: scale(1.05);\nbox-shadow: 0 8px 24px rgb(0 0 0 / .2);" },
  { kind: "active", label: "누름", example: "transform: scale(.97);" },
];

/** 편집 화면 미리보기용 규칙: 선택 상자가 덮어 :hover 가 걸리지 않으므로 창이 직접 그린다 (코어 states.rs 와 같은 거르기) */
function previewCss(id: string, decls: string) {
  const safeId = id.replace(/[^\w-]/g, "");
  const body = decls
    .split(";")
    .map((d) => d.trim())
    .filter((d) => d.includes(":") && !/[{}<>@]/.test(d))
    .map((d) => (/!\s*important$/i.test(d) ? d : `${d} !important`))
    .join(";");
  return body ? `.slide-render .sf-el[data-el-id="${safeId}"]{${body}}` : "";
}

/**
 * 요소 속성 창 (프론트엔드 모드): 선택한 개체의 HTML id·클래스·CSS.
 * 내보낸 웹에서 id 는 `id="…"`, 클래스는 class 끝, CSS 는 인라인 스타일 맨 끝(zip 에선 css/style.css)에 들어간다.
 */
function WebPane() {
  const els = useSelectedElements();
  const el = els.length === 1 ? els[0] : null;
  const [htmlId, setHtmlId] = useState("");
  const [classes, setClasses] = useState("");
  const [css, setCss] = useState("");
  const [hoverCss, setHoverCss] = useState("");
  const [activeCss, setActiveCss] = useState("");
  const [preview, setPreview] = useState<StateKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHtmlId(el?.web?.htmlId ?? "");
    setClasses((el?.web?.classes ?? []).join(" "));
    setCss(el?.web?.css ?? "");
    setHoverCss(el?.web?.hoverCss ?? "");
    setActiveCss(el?.web?.activeCss ?? "");
    setError(null);
  }, [el?.id, el?.web]);
  useEffect(() => setPreview(null), [el?.id]);

  if (!el) {
    return <div className="bg-pane bg-muted">{els.length > 1 ? "개체를 하나만 선택하세요." : "개체를 선택하면 HTML id·클래스·CSS 를 정할 수 있습니다."}</div>;
  }

  const idBad = htmlId.trim() !== "" && !isWebName(htmlId.trim());
  const badClass = classes.split(/\s+/).find((c) => c && (!isWebName(c) || c.startsWith("sf-")));
  const dirty =
    htmlId !== (el.web?.htmlId ?? "") ||
    classes !== (el.web?.classes ?? []).join(" ") ||
    css !== (el.web?.css ?? "") ||
    hoverCss !== (el.web?.hoverCss ?? "") ||
    activeCss !== (el.web?.activeCss ?? "");

  const save = async () => {
    setError(null);
    const ok = await editor().apply({
      type: "setWebProps",
      elementId: el.id,
      web: {
        ...el.web,
        htmlId: htmlId.trim(),
        classes: classes.split(/\s+/).filter(Boolean),
        css: css.trim(),
        hoverCss: hoverCss.trim(),
        activeCss: activeCss.trim(),
      },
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
      <fieldset className="bg-kinds">
        <legend>상태</legend>
        {STATES.map((st) => (
          <label key={st.kind} className="web-state">
            <span>{st.label}</span>
            <textarea
              className="code-input"
              rows={3}
              value={st.kind === "hover" ? hoverCss : activeCss}
              spellCheck={false}
              placeholder={st.example}
              onChange={(e) => (st.kind === "hover" ? setHoverCss : setActiveCss)(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save();
                e.stopPropagation();
              }}
            />
          </label>
        ))}
        <div className="bg-row" role="group" aria-label="상태 미리보기">
          <span className="bg-muted">미리보기</span>
          <button type="button" className="fmt-btn" aria-pressed={preview === null} onClick={() => setPreview(null)}>
            기본
          </button>
          {STATES.map((st) => (
            <button key={st.kind} type="button" className="fmt-btn" aria-pressed={preview === st.kind} onClick={() => setPreview(preview === st.kind ? null : st.kind)}>
              {st.label}
            </button>
          ))}
        </div>
        {preview && <style>{previewCss(el.id, preview === "hover" ? hoverCss : preview === "active" ? hoverCss + ";" + activeCss : "")}</style>}
        <span className="bg-muted">
          마우스를 올리거나 키보드 초점이 오면 <code>:hover</code>, 누르는 동안 <code>:active</code> 로 내보냅니다. 부드럽게 바꾸려면 위 CSS 에{" "}
          <code>transition: all .2s</code> 를 넣으세요.
        </span>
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

const pane: PaneDef = { id: "web", title: "요소 속성", Component: WebPane, width: 300, level: "frontend" };
export default pane;
