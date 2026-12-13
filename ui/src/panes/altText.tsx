import { AlertTriangle, CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { altTextStatus, buildImageAltContent } from "../editor/altText.ts";
import { setContent } from "../editor/objects.ts";
import { editor, useSelectedElements } from "../editor/store.ts";
import type { Element } from "../model.ts";
import type { PaneDef } from "./registry.ts";
import "./altText.css";

export type ImageElement = Element & { content: Extract<Element["content"], { type: "image" }> };
type ChartElement = Element & { content: Extract<Element["content"], { type: "chart" }> };

const STATUS_TEXT = {
  decorative: "장식용으로 표시됨 (스크린 리더 건너뜀)",
  ok: "대체 텍스트 입력됨",
  filename: "파일 이름 형태입니다. 그림 내용을 설명해 주세요.",
  empty: "대체 텍스트가 비어 있습니다 (WCAG 1.1.1)",
} as const;

/** 그림 대체 텍스트 및 장식용 여부 편집기 (대체 텍스트 창 · 서식 창 공용) */
export function ImageAltEditor({ el }: { el: ImageElement }) {
  const [draft, setDraft] = useState(el.content.alt);
  const decorative = !!el.content.decorative;

  useEffect(() => {
    setDraft(el.content.alt);
  }, [el.id, el.content.alt]);

  const status = altTextStatus(draft, decorative);
  const isOk = status === "ok" || status === "decorative";

  const commit = (nextAlt: string, nextDecorative: boolean) => {
    const next = buildImageAltContent(el.content, nextAlt, nextDecorative);
    if (next.alt === el.content.alt && !!next.decorative === decorative) return;
    void setContent(el.id, next);
  };

  return (
    <div className="alt-editor">
      <div className={`alt-status ${isOk ? "is-ok" : "is-warn"}`} role="status">
        {isOk ? <CircleCheck size={14} /> : <AlertTriangle size={14} />}
        <span>{STATUS_TEXT[status]}</span>
      </div>
      <textarea
        className="alt-textarea"
        rows={4}
        aria-label="대체 텍스트 설명"
        placeholder="예: 2026년 분기별 매출이 꾸준히 증가하는 막대 그래프"
        disabled={decorative}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commit(draft, decorative)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            commit(draft, decorative);
          }
          e.stopPropagation();
        }}
      />
      <div className="alt-actions">
        <button
          type="button"
          disabled={decorative || draft.trim() === el.content.alt}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => commit(draft, decorative)}
        >
          적용
        </button>
        <button
          type="button"
          disabled={decorative || (!draft && !el.content.alt)}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            setDraft("");
            commit("", false);
          }}
        >
          지우기
        </button>
      </div>
      <label className="alt-check">
        <input type="checkbox" checked={decorative} onChange={(e) => commit(draft, e.target.checked)} />
        장식용으로 표시
      </label>
      <p className="alt-hint">
        시각적 장식일 뿐 정보 전달 목적이 아닌 경우 선택합니다. HTML 내보내기 시 스크린 리더가 건너뜁니다.
      </p>
    </div>
  );
}

/** 차트 제목(대체 설명) 편집기 */
function ChartAltEditor({ el }: { el: ChartElement }) {
  const [title, setTitle] = useState(el.content.title);

  useEffect(() => {
    setTitle(el.content.title);
  }, [el.id, el.content.title]);

  const hasTitle = title.trim().length > 0;
  const commit = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === el.content.title) return;
    void setContent(el.id, { ...el.content, title: trimmed });
  };

  return (
    <div className="alt-editor">
      <div className={`alt-status ${hasTitle ? "is-ok" : "is-warn"}`} role="status">
        {hasTitle ? <CircleCheck size={14} /> : <AlertTriangle size={14} />}
        <span>{hasTitle ? "차트 제목(대체 설명) 입력됨" : "차트 제목이 비어 있습니다 (WCAG 1.1.1)"}</span>
      </div>
      <input
        type="text"
        className="alt-input"
        aria-label="차트 제목"
        placeholder="예: 2026년 분기별 매출 추이"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => commit(title)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(title);
          }
          e.stopPropagation();
        }}
      />
      <div className="alt-actions">
        <button
          type="button"
          disabled={title.trim() === el.content.title}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => commit(title)}
        >
          적용
        </button>
        <button
          type="button"
          disabled={!title && !el.content.title}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            setTitle("");
            commit("");
          }}
        >
          지우기
        </button>
      </div>
    </div>
  );
}

function AltTextPane() {
  const els = useSelectedElements();
  const single = els.length === 1 ? els[0] : null;

  return (
    <div className="bg-pane alt-pane">
      {single?.content.type === "image" ? (
        <>
          <p className="alt-guide">화면을 볼 수 없는 사람을 위해 개체의 내용과 맥락을 1~2문장으로 간결하게 설명하세요.</p>
          <ImageAltEditor el={single as ImageElement} />
        </>
      ) : single?.content.type === "chart" ? (
        <>
          <p className="alt-guide">차트가 나타내는 주제와 핵심 수치를 알 수 있도록 제목을 입력하세요.</p>
          <ChartAltEditor el={single as ChartElement} />
        </>
      ) : (
        <div className="alt-editor">
          <p className="alt-guide">그림 또는 차트를 하나 선택하면 대체 텍스트를 입력할 수 있습니다.</p>
          <div className="alt-actions">
            <button type="button" onClick={() => editor().toggleRightPane("accessibility")}>
              접근성 검사 열기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const pane: PaneDef = { id: "altText", title: "대체 텍스트", width: 300, Component: AltTextPane };
export default pane;
