import { AlertTriangle, ChevronDown, ChevronRight, CircleCheck, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { checkAccessibility, ISSUE_HELP, ISSUE_TITLES, titleElement, type Issue, type IssueKind } from "../editor/accessibility.ts";
import { editor, useEditor } from "../editor/store.ts";
import type { Element } from "../model.ts";
import type { PaneDef } from "./registry.ts";
import "./accessibility.css";

/**
 * 접근성 창: 문서를 고칠 때마다 다시 검사해 오류·경고를 보여 준다.
 * 항목을 누르면 그 슬라이드·개체로 이동하고, 대체 텍스트·머리글 행·읽기 순서는 여기서 바로 고친다.
 */

const keyOf = (i: Issue) => `${i.kind}:${i.slideId}:${i.elementId ?? ""}`;

function reveal(i: Issue) {
  const s = editor();
  if (s.view !== "normal") s.setView("normal");
  s.selectSlide(i.slideId);
  if (i.elementId) s.setSelection([i.elementId]);
}

function findElement(i: Issue): Element | undefined {
  return editor()
    .doc?.slides.find((s) => s.id === i.slideId)
    ?.elements.find((e) => e.id === i.elementId);
}

function AltFix({ issue }: { issue: Issue }) {
  const [alt, setAlt] = useState("");
  const save = () => {
    const el = findElement(issue);
    if (!el || el.content.type !== "image" || !alt.trim()) return;
    void editor().apply({ type: "setContent", elementId: el.id, content: { ...el.content, alt: alt.trim() } });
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
      <button type="submit" className="a11y-btn" disabled={!alt.trim()}>
        대체 텍스트 적용
      </button>
    </form>
  );
}

function QuickFix({ issue }: { issue: Issue }) {
  if (issue.kind === "altText") return <AltFix issue={issue} />;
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
                  슬라이드 {i.slideIndex + 1} · {i.label}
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

function Section({ severity, issues, active, onPick }: { severity: Issue["severity"]; issues: Issue[]; active: string | null; onPick: (i: Issue) => void }) {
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
  const pick = (i: Issue) => {
    setActive(keyOf(i));
    reveal(i);
  };

  if (!issues.length) {
    return (
      <div className="a11y-empty">
        <CircleCheck size={28} />
        <p>접근성 문제가 없습니다.</p>
        <p className="a11y-note">장애가 있는 사람도 이 프레젠테이션을 읽는 데 어려움이 없을 것입니다.</p>
      </div>
    );
  }
  return (
    <div className="a11y-pane">
      <Section severity="error" issues={issues.filter((i) => i.severity === "error")} active={active} onPick={pick} />
      <Section severity="warning" issues={issues.filter((i) => i.severity === "warning")} active={active} onPick={pick} />
      <p className="a11y-note">문서를 고치면 바로 다시 검사합니다. 읽기 순서는 개체 순서(맨 뒤 개체가 먼저)와 같습니다.</p>
    </div>
  );
}

const pane: PaneDef = { id: "accessibility", title: "접근성", width: 300, Component: AccessibilityPane };
export default pane;
