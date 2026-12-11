import { useEffect, useRef, useState } from "react";
import { bodyOf, commitBody, commitTitle, linesOf, newSlideAfter, OUTLINE_MAX_LEVEL, titleOf, titleText, useOutline, type OutlineLine } from "../editor/outline.ts";
import { editor, useEditor } from "../editor/store.ts";
import type { Slide } from "../model.ts";
import "./outline.css";

/**
 * 개요 보기의 왼쪽 창: 슬라이드마다 제목 줄과 본문 줄.
 * Enter 새 줄(제목에서는 새 슬라이드), Tab/Shift+Tab 수준 내리기·올리기, Backspace 로 줄 합치기, ↑↓ 줄 이동.
 * 줄을 떠날 때(포커스가 슬라이드 밖으로 나갈 때) 한 번에 저장한다.
 */

const lineKey = (slideId: string, line: number | "title") => `${slideId}:${line}`;

function focusLine(key: string, caret?: number) {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLInputElement>(`.outline-panel [data-outline="${CSS.escape(key)}"]`);
    if (!el) return;
    el.focus();
    const at = caret ?? el.value.length;
    el.setSelectionRange(at, at);
  });
}

/** 화면 순서로 다음/이전 줄 */
function stepLine(from: HTMLElement, dir: 1 | -1) {
  const all = [...document.querySelectorAll<HTMLInputElement>(".outline-panel [data-outline]")];
  const next = all[all.indexOf(from as HTMLInputElement) + dir];
  if (next) focusLine(next.dataset.outline!);
}

function OutlineSlide({ slide, index, current }: { slide: Slide; index: number; current: boolean }) {
  const hasTitle = !!titleOf(slide);
  const hasBody = !!bodyOf(slide);
  const srcTitle = titleText(slide);
  const srcLines = linesOf(bodyOf(slide));
  const srcKey = JSON.stringify([srcTitle, srcLines]);
  const [title, setTitle] = useState(srcTitle);
  const [lines, setLines] = useState<OutlineLine[]>(srcLines);
  const box = useRef<HTMLDivElement>(null);
  // 바깥에서 바뀐 내용(캔버스 편집·되돌리기)은 고치는 중이 아닐 때 받아 온다
  useEffect(() => {
    if (box.current?.contains(document.activeElement)) return;
    setTitle(srcTitle);
    setLines(srcLines);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey]);
  const linesRef = useRef(lines);
  linesRef.current = lines;

  const editLine = (i: number, patch: Partial<OutlineLine>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const onLineKey = (e: React.KeyboardEvent<HTMLInputElement>, i: number) => {
    const input = e.currentTarget;
    const line = lines[i];
    const caret = input.selectionStart ?? 0;
    if (e.key === "Enter") {
      e.preventDefault();
      const before = line.text.slice(0, caret);
      const after = line.text.slice(input.selectionEnd ?? caret);
      setLines((ls) => [...ls.slice(0, i), { ...line, text: before }, { level: line.level, text: after, from: line.from }, ...ls.slice(i + 1)]);
      focusLine(lineKey(slide.id, i + 1), 0);
    } else if (e.key === "Tab") {
      e.preventDefault();
      const level = Math.max(0, Math.min(OUTLINE_MAX_LEVEL, line.level + (e.shiftKey ? -1 : 1)));
      editLine(i, { level });
    } else if (e.key === "Backspace" && caret === 0 && input.selectionEnd === 0) {
      e.preventDefault();
      if (line.level > 0 && line.text) return editLine(i, { level: line.level - 1 });
      if (i === 0) {
        if (!line.text) setLines((ls) => ls.slice(1));
        if (hasTitle) focusLine(lineKey(slide.id, "title"));
        return;
      }
      const prev = lines[i - 1];
      setLines((ls) => [...ls.slice(0, i - 1), { ...prev, text: prev.text + line.text }, ...ls.slice(i + 1)]);
      focusLine(lineKey(slide.id, i - 1), prev.text.length);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      stepLine(input, e.key === "ArrowDown" ? 1 : -1);
    }
  };

  const onTitleKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commitTitle(slide.id, title).then(() => newSlideAfter(slide.id));
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      stepLine(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Tab" && !e.shiftKey && hasBody && lines.length === 0) {
      // 본문이 비었으면 Tab 으로 첫 본문 줄을 만든다
      e.preventDefault();
      setLines([{ text: "", level: 0, from: 0 }]);
      focusLine(lineKey(slide.id, 0));
    }
  };

  return (
    <div
      ref={box}
      className={`outline-slide${current ? " is-current" : ""}${slide.hidden ? " is-hidden" : ""}`}
      onFocus={() => {
        if (editor().currentSlideId !== slide.id) editor().selectSlide(slide.id);
      }}
      onBlur={(e) => {
        if (box.current?.contains(e.relatedTarget as Node | null)) return;
        void commitBody(slide.id, linesRef.current);
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="outline-title-row">
        <span className="outline-num">{index + 1}</span>
        <span className="outline-icon" aria-hidden="true" />
        {hasTitle ? (
          <input
            className="outline-title"
            data-outline={lineKey(slide.id, "title")}
            value={title}
            placeholder="제목 입력"
            aria-label={`슬라이드 ${index + 1} 제목`}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void commitTitle(slide.id, title)}
            onKeyDown={onTitleKey}
          />
        ) : (
          <span className="outline-none" title="이 슬라이드에는 제목 개체 틀이 없습니다">
            (제목 개체 틀 없음)
          </span>
        )}
      </div>
      {lines.map((l, i) => (
        <input
          key={i}
          className="outline-line"
          style={{ paddingLeft: 30 + l.level * 18 }}
          data-outline={lineKey(slide.id, i)}
          value={l.text}
          aria-label={`슬라이드 ${index + 1} 본문 ${i + 1}째 줄, 수준 ${l.level + 1}`}
          onChange={(e) => editLine(i, { text: e.target.value })}
          onKeyDown={(e) => onLineKey(e, i)}
        />
      ))}
    </div>
  );
}

export function OutlinePanel() {
  const doc = useEditor((s) => s.doc);
  const current = useEditor((s) => s.currentSlideId);
  const focus = useOutline((s) => s.focus);
  useEffect(() => {
    if (!focus) return;
    useOutline.getState().setFocus(null);
    focusLine(focus);
  }, [focus, doc]);

  if (!doc) return <aside className="slide-panel outline-panel" />;
  return (
    <aside className="slide-panel outline-panel" aria-label="개요">
      {doc.slides.map((s, i) => (
        <OutlineSlide key={s.id} slide={s} index={i} current={s.id === current} />
      ))}
    </aside>
  );
}
