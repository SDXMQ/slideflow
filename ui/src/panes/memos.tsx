import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, CornerDownRight, Link2, MessageSquare, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { collectMemos, makeReply, removeReply, stepMemo } from "../editor/memoNav.ts";
import { editor, useCurrentSlide, useEditor, useSelectedElements } from "../editor/store.ts";
import type { Id, Memo } from "../model.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 메모 창: 현재 슬라이드의 메모 목록·추가·수정·삭제·해결·답글·탐색 (각각 코어 커맨드 1회, Undo 가능).
 * 메모는 슬라이드에 그려지지 않고 내보낸 HTML 소스에 주석으로만 남는다.
 */

const AUTHOR_KEY = "slideflow.memoAuthor";
const FOCUS_EVENT = "slideflow:new-memo";
let focusPending = false;
let focusedMemoId: Id | null = null;

/** 메모 창을 열고 새 메모 입력란에 포커스 */
export function openNewMemo() {
  focusPending = true;
  if (editor().rightPane !== "memos") editor().toggleRightPane("memos");
  window.dispatchEvent(new Event(FOCUS_EVENT));
}

/** 문서 전체 메모 사이를 이전(-1)/다음(+1)으로 순환 이동한다 */
export function jumpMemo(dir: 1 | -1, includeResolved = true): boolean {
  const s = editor();
  const refs = collectMemos(s.doc, includeResolved);
  const next = stepMemo(refs, s.currentSlideId, focusedMemoId, dir);
  if (!next) {
    s.setError("이동할 메모가 없습니다.");
    return false;
  }
  focusedMemoId = next.memoId;
  if (s.currentSlideId !== next.slideId) s.selectSlide(next.slideId);
  if (s.rightPane !== "memos") s.toggleRightPane("memos");
  window.dispatchEvent(new CustomEvent("slideflow:focus-memo", { detail: next.memoId }));
  return true;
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
  const sel = useSelectedElements();
  const singleEl = sel.length === 1 ? sel[0] : undefined;
  const [author, setAuthor] = useState(() => localStorage.getItem(AUTHOR_KEY) ?? "");
  const [draft, setDraft] = useState("");
  const [attachEl, setAttachEl] = useState(true);
  const [hideResolved, setHideResolved] = useState(false);
  const [activeMemoId, setActiveMemoId] = useState<Id | null>(focusedMemoId);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const focus = () => {
      focusPending = false;
      inputRef.current?.focus();
    };
    const onFocusMemo = (e: Event) => {
      const id = (e as CustomEvent<Id>).detail;
      focusedMemoId = id;
      setActiveMemoId(id);
    };
    if (focusPending) focus();
    window.addEventListener(FOCUS_EVENT, focus);
    window.addEventListener("slideflow:focus-memo", onFocusMemo);
    return () => {
      window.removeEventListener(FOCUS_EVENT, focus);
      window.removeEventListener("slideflow:focus-memo", onFocusMemo);
    };
  }, []);

  if (!slide) return <div className="placeholder">슬라이드가 없습니다</div>;
  const allMemos = slide.memos ?? [];
  const memos = hideResolved ? allMemos.filter((m) => !m.resolved) : allMemos;

  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    const memo: Memo = { id: "", text, createdAt: new Date().toISOString() };
    if (author.trim()) memo.author = author.trim();
    if (singleEl && attachEl) memo.elementId = singleEl.id;
    if (await editor().apply({ type: "addMemo", slideId: slide.id, memo })) setDraft("");
  };

  return (
    <div className="memo-pane">
      <div className="memo-nav-bar">
        <button type="button" className="memo-btn" onClick={() => jumpMemo(-1, !hideResolved)} title="이전 메모">
          <ChevronLeft size={14} /> 이전
        </button>
        <button type="button" className="memo-btn" onClick={() => jumpMemo(1, !hideResolved)} title="다음 메모">
          다음 <ChevronRight size={14} />
        </button>
        <label className="memo-filter-check">
          <input type="checkbox" checked={hideResolved} onChange={(e) => setHideResolved(e.target.checked)} />
          해결됨 숨기기
        </label>
      </div>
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
      {singleEl && (
        <label className="memo-filter-check">
          <input type="checkbox" checked={attachEl} onChange={(e) => setAttachEl(e.target.checked)} />
          선택 개체({singleEl.name?.trim() || singleEl.id})에 연결
        </label>
      )}
      <div className="memo-actions">
        <button type="button" className="memo-btn is-primary" disabled={!draft.trim()} onClick={add}>
          메모 추가
        </button>
      </div>
      {memos.length === 0 ? (
        <div className="placeholder">{allMemos.length ? "표시할 미해결 메모가 없습니다" : "이 슬라이드에는 메모가 없습니다"}</div>
      ) : (
        <ul className="memo-list">
          {memos.map((m) => (
            <MemoItem
              key={m.id}
              slideId={slide.id}
              memo={m}
              author={author}
              active={activeMemoId === m.id}
              onActivate={() => {
                focusedMemoId = m.id;
                setActiveMemoId(m.id);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function MemoItem({
  slideId,
  memo,
  author,
  active,
  onActivate,
}: {
  slideId: Id;
  memo: Memo;
  author: string;
  active: boolean;
  onActivate: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memo.text);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  useEffect(() => setText(memo.text), [memo.text]);

  const save = async () => {
    const t = text.trim();
    if (!t || t === memo.text) return setEditing(false);
    if (await editor().apply({ type: "updateMemo", slideId, memo: { ...memo, text: t } })) setEditing(false);
  };
  const toggleResolve = () =>
    editor().apply({ type: "updateMemo", slideId, memo: { ...memo, resolved: !memo.resolved } });
  const addReply = async () => {
    const clean = replyText.trim();
    if (!clean) return;
    const reply = makeReply(clean, author);
    const next: Memo = { ...memo, replies: [...(memo.replies ?? []), reply] };
    if (await editor().apply({ type: "updateMemo", slideId, memo: next })) {
      setReplyText("");
      setReplyOpen(false);
    }
  };
  const date = memo.createdAt ? new Date(memo.createdAt) : null;
  const replies = memo.replies ?? [];

  return (
    <li className={`memo-item${memo.resolved ? " is-resolved" : ""}${active ? " is-active" : ""}`} onClick={onActivate}>
      <div className="memo-meta">
        <span className="memo-who">{memo.author || "익명"}</span>
        {memo.resolved && <span className="memo-resolved-tag">해결됨</span>}
        {date && !Number.isNaN(date.getTime()) && <span className="memo-when">{date.toLocaleString("ko-KR")}</span>}
        <span className="memo-tools">
          <button
            type="button"
            className="icon-btn"
            title={memo.resolved ? "스레드 다시 열기" : "해결로 표시"}
            onClick={(e) => {
              e.stopPropagation();
              void toggleResolve();
            }}
          >
            {memo.resolved ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            title="답글 달기"
            onClick={(e) => {
              e.stopPropagation();
              setReplyOpen((v) => !v);
            }}
          >
            <CornerDownRight size={14} />
          </button>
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
      {memo.elementId && (
        <button
          type="button"
          className="memo-el-link"
          title="연결된 개체 선택"
          onClick={(e) => {
            e.stopPropagation();
            editor().setSelection([memo.elementId!]);
          }}
        >
          <Link2 size={11} /> 개체 #{memo.elementId}
        </button>
      )}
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
      {replies.length > 0 && (
        <ul className="memo-replies">
          {replies.map((r) => (
            <li key={r.id} className="memo-reply">
              <div className="memo-meta">
                <span className="memo-who">{r.author || "익명"}</span>
                {r.createdAt && <span className="memo-when">{new Date(r.createdAt).toLocaleString("ko-KR")}</span>}
                <span className="memo-tools">
                  <button
                    type="button"
                    className="icon-btn"
                    title="답글 삭제"
                    onClick={() => editor().apply({ type: "updateMemo", slideId, memo: removeReply(memo, r.id) })}
                  >
                    <Trash2 size={12} />
                  </button>
                </span>
              </div>
              <div className="memo-text">{r.text}</div>
            </li>
          ))}
        </ul>
      )}
      {replyOpen && (
        <div className="memo-reply-form">
          <input
            type="text"
            className="memo-reply-input"
            autoFocus
            value={replyText}
            placeholder="답글 입력 (Enter)"
            onChange={(e) => setReplyText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") void addReply();
              if (e.key === "Escape") setReplyOpen(false);
            }}
          />
          <button type="button" className="memo-btn is-primary" disabled={!replyText.trim()} onClick={() => void addReply()}>
            등록
          </button>
        </div>
      )}
    </li>
  );
}

const pane: PaneDef = { id: "memos", title: "메모", width: 300, Component: MemosPane };
export default pane;
