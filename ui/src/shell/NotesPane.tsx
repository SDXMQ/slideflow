import { useEffect, useRef, useState } from "react";
import { passToGlobal } from "../canvas/TextEditor.tsx";
import { registerPendingEdit } from "../editor/pending.ts";
import { editor, useCurrentSlide } from "../editor/store.ts";
import { useProofing } from "../editor/proofing.ts";

/** 슬라이드별 발표자 노트. 포커스를 잃을 때(또는 저장·쇼·닫기 전) 바뀐 경우에만 setSlideNotes 1회 커밋 */
export function NotesPane() {
  const slide = useCurrentSlide();
  const spellcheck = useProofing((s) => s.spellcheck);
  const lang = useProofing((s) => s.lang);
  const [draft, setDraft] = useState(slide?.notes ?? "");
  useEffect(() => setDraft(slide?.notes ?? ""), [slide?.id, slide?.notes]);

  // 저장 전 커밋 뒤 곧바로 초점을 잃어도 같은 내용을 두 번 보내지 않게
  const sent = useRef<string | null>(null);
  useEffect(() => {
    sent.current = null;
  }, [slide?.id]);
  const commit = () => {
    if (!slide || draft === slide.notes || draft === sent.current) return;
    sent.current = draft;
    return editor().apply({ type: "setSlideNotes", slideId: slide.id, notes: draft });
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const unregister = useRef<(() => void) | null>(null);
  useEffect(() => () => unregister.current?.(), []);

  if (!slide) return null;
  return (
    <div className="notes-pane">
      <textarea
        className="notes-input"
        placeholder="클릭하여 슬라이드 노트 추가"
        spellCheck={spellcheck}
        lang={lang}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => {
          unregister.current?.();
          unregister.current = registerPendingEdit(() => commitRef.current());
        }}
        onBlur={() => {
          unregister.current?.();
          unregister.current = null;
          void commit();
        }}
        onKeyDown={(e) => {
          if (!passToGlobal(e)) e.stopPropagation();
        }}
      />
    </div>
  );
}
