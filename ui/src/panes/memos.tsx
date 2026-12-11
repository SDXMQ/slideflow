import { useEffect, useRef, useState } from "react";
import { MessageSquare, Pencil, Trash2 } from "lucide-react";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import type { Id, Memo } from "../model.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 메모 창: 현재 슬라이드의 메모 목록·추가·수정·삭제 (각각 코어 커맨드 1회, Undo 가능).
 * 메모는 슬라이드에 그려지지 않고 내보낸 HTML 소스에 주석으로만 남는다.
 *
 * 다른 곳에서 쓰는 것:
 * - `openNewMemo()` — 메모 창을 열고 새 메모 입력란에 포커스 (그리기 탭 "새 메모", 보기 탭 등)
 * - `<MemoBadge slideId />` — 메모 개수 배지 (썸네일 등에 붙이기용, 0개면 아무것도 안 그림)
 */

const AUTHOR_KEY = "slideflow.memoAuthor";
const FOCUS_EVENT = "slideflow:new-memo";
let focusPending = false;

/** 메모 창을 열고 새 메모 입력란에 포커스 */
export function openNewMemo() {
  focusPending = true;
  if (editor().rightPane !== "memos") editor().toggleRightPane("memos");
  window.dispatchEvent(new Event(FOCUS_EVENT));
}

/** 슬라이드 메모 개수 배지 */
export function MemoBadge({ slideId }: { slideId: Id }) {
  const count = useEditor((s) => s.doc?.slides.find((x) => x.id === slideId)?.memos?.length ?? 0);
  if (count === 0) return null;
  return (
    <span className="memo-badge" title={`메모 ${count}개`}>
      <MessageSquare size={10} strokeWidth={2} />
      {count}
    </span>
  );
}

function MemosPane() {
  const slide = useCurrentSlide();
  const slideNo = useEditor((s) => (s.doc?.slides.findIndex((x) => x.id === s.currentSlideId) ?? -1) + 1);
  const [author, setAuthor] = useState(() => localStorage.getItem(AUTHOR_KEY) ?? "");
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const focus = () => {
      focusPending = false;
      inputRef.current?.focus();
    };
    if (focusPending) focus();
    window.addEventListener(FOCUS_EVENT, focus);
    return () => window.removeEventListener(FOCUS_EVENT, focus);
  }, []);

  if (!slide) return <div className="placeholder">슬라이드가 없습니다</div>;
  const memos = slide.memos ?? [];

  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    const memo: Memo = { id: "", text, createdAt: new Date().toISOString() };
    if (author.trim()) memo.author = author.trim();
    if (await editor().apply({ type: "addMemo", slideId: slide.id, memo })) setDraft("");
  };

  return (
    <div className="memo-pane">
      <p className="memo-hint">메모는 슬라이드에 보이지 않고, 내보낸 HTML 파일의 소스에 주석으로만 남습니다.</p>
      <label className="memo-author">
        <span>작성자</span>
        <input
          value={author}
          placeholder="(선택)"
          onChange={(e) => {
            setAuthor(e.target.value);
            localStorage.setItem(AUTHOR_KEY, e.target.value);
          }}
        />
      </label>
      <textarea
        ref={inputRef}
        className="memo-input"
        rows={3}
        value={draft}
        placeholder={`슬라이드 ${slideNo}에 메모 추가 (Ctrl+Enter)`}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) add();
        }}
      />
      <div className="memo-actions">
        <button type="button" className="memo-btn is-primary" disabled={!draft.trim()} onClick={add}>
          메모 추가
        </button>
      </div>
      {memos.length === 0 ? (
        <div className="placeholder">이 슬라이드에는 메모가 없습니다</div>
      ) : (
        <ul className="memo-list">
          {memos.map((m) => (
            <MemoItem key={m.id} slideId={slide.id} memo={m} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MemoItem({ slideId, memo }: { slideId: Id; memo: Memo }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memo.text);
  useEffect(() => setText(memo.text), [memo.text]);

  const save = async () => {
    const t = text.trim();
    if (!t || t === memo.text) return setEditing(false);
    if (await editor().apply({ type: "updateMemo", slideId, memo: { ...memo, text: t } })) setEditing(false);
  };
  const date = memo.createdAt ? new Date(memo.createdAt) : null;

  return (
    <li className="memo-item">
      <div className="memo-meta">
        <span className="memo-who">{memo.author || "익명"}</span>
        {date && !Number.isNaN(date.getTime()) && <span className="memo-when">{date.toLocaleString("ko-KR")}</span>}
        <span className="memo-tools">
          <button type="button" className="icon-btn" title="편집" onClick={() => setEditing(true)}>
            <Pencil size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="삭제"
            onClick={() => editor().apply({ type: "deleteMemo", slideId, memoId: memo.id })}
          >
            <Trash2 size={14} />
          </button>
        </span>
      </div>
      {editing ? (
        <>
          <textarea
            className="memo-input"
            rows={3}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
              if (e.key === "Escape") {
                setText(memo.text);
                setEditing(false);
              }
            }}
          />
          <div className="memo-actions">
            <button
              type="button"
              className="memo-btn"
              onClick={() => {
                setText(memo.text);
                setEditing(false);
              }}
            >
              취소
            </button>
            <button type="button" className="memo-btn is-primary" onClick={save}>
              저장
            </button>
          </div>
        </>
      ) : (
        <div className="memo-text">{memo.text}</div>
      )}
    </li>
  );
}

const pane: PaneDef = { id: "memos", title: "메모", width: 300, level: "advanced", Component: MemosPane };
export default pane;
