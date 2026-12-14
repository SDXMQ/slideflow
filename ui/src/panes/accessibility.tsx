import { AlertTriangle, ChevronDown, ChevronRight, CircleCheck, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { checkAccessibility, ISSUE_HELP, ISSUE_TITLES, titleElement, type Issue, type IssueKind, type Severity } from "../editor/accessibility.ts";
import { editor, useEditor } from "../editor/store.ts";
import { clone, type Element } from "../model.ts";
import type { PaneDef } from "./registry.ts";
import "./accessibility.css";

/**
 * 접근성 창: WCAG 2.1 AA + HTML 시맨틱 기준으로 실시간 검사하고 오류·경고를 바로 고친다.
 */

const keyOf = (i: Issue) => `${i.kind}:${i.slideId}:${i.elementId ?? ""}`;

const LANG_OPTIONS = [
  { value: "", label: "미지정 (기본 ko)" },
  { value: "ko", label: "한국어 (ko)" },
  { value: "en", label: "English (en)" },
  { value: "en-US", label: "English US (en-US)" },
  { value: "ja", label: "日本語 (ja)" },
  { value: "zh-CN", label: "中文 (zh-CN)" },
];

function reveal(i: Issue) {
  const s = editor();
  if (s.view !== "normal") s.setView("normal");
  if (i.slideId) s.selectSlide(i.slideId);
  if (i.elementId) s.setSelection([i.elementId]);
}

function findElement(i: Issue): Element | undefined {
  return editor()
    .doc?.slides.find((s) => s.id === i.slideId)
    ?.elements.find((e) => e.id === i.elementId);
}

function AltFix({ issue }: { issue: Issue }) {
  const existing = findElement(issue);
  const initial = existing?.content.type === "image" ? existing.content.alt : "";
  const [alt, setAlt] = useState(initial);
  const save = () => {
    const el = findElement(issue);
    if (!el || el.content.type !== "image" || !alt.trim()) return;
    void editor().apply({ type: "setContent", elementId: el.id, content: { ...el.content, alt: alt.trim(), decorative: false } });
  };
  const markDecorative = () => {
    const el = findElement(issue);
    if (!el || el.content.type !== "image") return;
    void editor().apply({ type: "setContent", elementId: el.id, content: { ...el.content, alt: "", decorative: true } });
  };
  return (
    <form
      className="a11y-fix"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <textarea rows={2} placeholder="예: 분기별 매출이 오른쪽으로 갈수록 늘어나는 막대 차트" value={alt} onChange={(e) => setAlt(e.target.value)} />
      <div className="a11y-fix-row">
        <button type="submit" className="a11y-btn" disabled={!alt.trim()}>
          대체 텍스트 적용
        </button>
        <button type="button" className="a11y-btn a11y-btn-sub" onClick={markDecorative}>
          장식용 그림으로 표시
        </button>
      </div>
    </form>
  );
}

function TitleFix() {
  const current = editor().doc?.meta.title ?? "";
  const [title, setTitle] = useState(current);
  return (
    <form
      className="a11y-fix"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) void editor().apply({ type: "setDocMeta", title: title.trim() });
      }}
    >
      <input type="text" value={title} placeholder="프레젠테이션 제목 입력" onChange={(e) => setTitle(e.target.value)} />
      <button type="submit" className="a11y-btn" disabled={!title.trim()}>
        문서 제목 적용
      </button>
    </form>
  );
}

function ChartTitleFix({ issue }: { issue: Issue }) {
  const [title, setTitle] = useState("");
  return (
    <form
      className="a11y-fix"
      onSubmit={(e) => {
        e.preventDefault();
        const el = findElement(issue);
        if (!el || el.content.type !== "chart" || !title.trim()) return;
        void editor().apply({ type: "setContent", elementId: el.id, content: { ...el.content, title: title.trim() } });
      }}
    >
      <input type="text" value={title} placeholder="차트 제목 입력" onChange={(e) => setTitle(e.target.value)} />
      <button type="submit" className="a11y-btn" disabled={!title.trim()}>
        차트 제목 적용
      </button>
    </form>
  );
}

function QuickFix({ issue }: { issue: Issue }) {
  if (issue.kind === "altText") return <AltFix issue={issue} />;
  if (issue.kind === "docTitle") return <TitleFix />;
  if (issue.kind === "docLang") {
    return (
      <div className="a11y-fix-row">
        <button type="button" className="a11y-btn" onClick={() => void editor().apply({ type: "setDocMeta", lang: "ko" })}>
          한국어(ko) 지정
        </button>
        <button type="button" className="a11y-btn a11y-btn-sub" onClick={() => void editor().apply({ type: "setDocMeta", lang: "en" })}>
          영어(en) 지정
        </button>
      </div>
    );
  }
  if (issue.kind === "chartTitle") return <ChartTitleFix issue={issue} />;
  if (issue.kind === "tableHeader") {
    return (
      <button
        type="button"
        className="a11y-btn"
        onClick={() => {
          const el = findElement(issue);
          if (el?.content.type === "table") void editor().apply({ type: "setContent", elementId: el.id, content: { ...el.content, headerRow: true } });
        }}
      >
        첫 행을 머리글로 지정
      </button>
    );
  }
  if (issue.kind === "readingOrder") {
    return (
      <button
        type="button"
        className="a11y-btn"
        title="제목을 개체 순서의 맨 앞(맨 뒤 레이어)으로 옮깁니다. 다른 개체와 겹치면 가려질 수 있습니다"
        onClick={() => {
          const slide = editor().doc?.slides.find((s) => s.id === issue.slideId);
          const title = slide && titleElement(slide);
          if (title) void editor().apply({ type: "setZIndex", elementId: title.id, index: 0 });
        }}
      >
        제목을 먼저 읽게 하기
      </button>
    );
  }
  if (issue.kind === "contrast" && issue.suggestedColor) {
    const el = findElement(issue);
    if (el?.content.type === "text") {
      return (
        <button
          type="button"
          className="a11y-btn"
          onClick={() => {
            const cur = findElement(issue);
            if (!cur || cur.content.type !== "text") return;
            const { type: _t, ...rest } = cur.content;
            const next = clone(rest);
            next.paragraphs.forEach((p) => p.runs.forEach((r) => (r.color = issue.suggestedColor)));
            void editor().apply({ type: "setTextContent", elementId: cur.id, content: next });
          }}
        >
          권장 고대비 글자색({issue.suggestedColor}) 적용
        </button>
      );
    }
  }
  return null;
}

function KindGroup({ kind, items, open, onToggle, active, onPick }: { kind: IssueKind; items: Issue[]; open: boolean; onToggle: () => void; active: string | null; onPick: (i: Issue) => void }) {
  return (
    <div className="a11y-group">
      <button type="button" className="a11y-group-head" onClick={onToggle} aria-expanded={open}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span>{ISSUE_TITLES[kind]}</span>
        <span className="a11y-count">{items.length}</span>
      </button>
      {open &&
        items.map((i) => {
          const k = keyOf(i);
          return (
            <div key={k} className={`a11y-item${active === k ? " is-active" : ""}`}>
              <button type="button" className="a11y-item-head" onClick={() => onPick(i)}>
                <span className="a11y-where">
                  {i.kind === "docTitle" || i.kind === "docLang" ? i.label : `슬라이드 ${i.slideIndex + 1} · ${i.label}`}
                  <span className="a11y-rule">{i.rule}</span>
                </span>
                <span className="a11y-detail">{i.detail}</span>
              </button>
              {active === k && (
                <div className="a11y-help">
                  <p>{ISSUE_HELP[kind]}</p>
                  <QuickFix issue={i} />
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}

function Section({ severity, issues, active, onPick }: { severity: Severity; issues: Issue[]; active: string | null; onPick: (i: Issue) => void }) {
  const [closed, setClosed] = useState<Set<IssueKind>>(new Set());
  const byKind = new Map<IssueKind, Issue[]>();
  for (const i of issues) byKind.set(i.kind, [...(byKind.get(i.kind) ?? []), i]);
  if (!issues.length) return null;
  const Icon = severity === "error" ? XCircle : AlertTriangle;
  return (
    <section className={`a11y-section is-${severity}`}>
      <h3>
        <Icon size={14} /> {severity === "error" ? "오류" : "경고"} {issues.length}
      </h3>
      {[...byKind].map(([kind, items]) => (
        <KindGroup
          key={kind}
          kind={kind}
          items={items}
          open={!closed.has(kind)}
          onToggle={() =>
            setClosed((s) => {
              const n = new Set(s);
              if (n.has(kind)) n.delete(kind);
              else n.add(kind);
              return n;
            })
          }
          active={active}
          onPick={onPick}
        />
      ))}
    </section>
  );
}

function AccessibilityPane() {
  const doc = useEditor((s) => s.doc);
  const issues = useMemo(() => checkAccessibility(doc), [doc]);
  const [active, setActive] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | Severity>("all");
  const pick = (i: Issue) => {
    setActive(keyOf(i));
    reveal(i);
  };

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const lang = doc?.meta.lang ?? "";
  const langKnown = LANG_OPTIONS.some((o) => o.value === lang);

  return (
    <div className="a11y-pane">
      <div className="a11y-top">
        <div className="a11y-summary">
          <span>오류 {errors.length}</span>
          <span>경고 {warnings.length}</span>
        </div>
        <label className="a11y-lang">
          <span>언어</span>
          <select
            aria-label="문서 언어 코드"
            value={lang}
            onChange={(e) => void editor().apply({ type: "setDocMeta", lang: e.target.value })}
          >
            {!langKnown && lang && <option value={lang}>{lang}</option>}
            {LANG_OPTIONS.map((o) => (
              <option key={o.value || "_none"} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <div className="a11y-filters" role="tablist" aria-label="접근성 항목 필터">
          {(
            [
              ["all", `전체 (${issues.length})`],
              ["error", `오류 (${errors.length})`],
              ["warning", `경고 (${warnings.length})`],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} className={`a11y-filter${filter === id ? " is-active" : ""}`} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {!issues.length ? (
        <div className="a11y-empty">
          <CircleCheck size={28} />
          <p>접근성 문제가 없습니다.</p>
          <p className="a11y-note">WCAG 2.1 AA 및 시맨틱 HTML 기준 주요 항목을 모두 충족합니다.</p>
        </div>
      ) : (
        <>
          {filter !== "warning" && <Section severity="error" issues={errors} active={active} onPick={pick} />}
          {filter !== "error" && <Section severity="warning" issues={warnings} active={active} onPick={pick} />}
          <p className="a11y-note">WCAG 2.1 AA 기준 실시간 검사입니다. 읽기 순서는 개체 순서(맨 아래 레이어부터)와 같습니다.</p>
        </>
      )}
    </div>
  );
}

const pane: PaneDef = { id: "accessibility", title: "접근성", width: 310, Component: AccessibilityPane };
export default pane;
