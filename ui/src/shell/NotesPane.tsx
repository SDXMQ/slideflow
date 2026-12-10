import { useEffect, useState } from "react";
import { editor, useCurrentSlide } from "../editor/store.ts";

/** 슬라이드별 발표자 노트. 포커스를 잃을 때 바뀐 경우에만 setSlideNotes 1회 커밋 */
export function NotesPane() {
  const slide = useCurrentSlide();
  const [draft, setDraft] = useState(slide?.notes ?? "");
  useEffect(() => setDraft(slide?.notes ?? ""), [slide?.id, slide?.notes]);

  if (!slide) return null;
  const commit = () => {
    if (draft !== slide.notes) editor().apply({ type: "setSlideNotes", slideId: slide.id, notes: draft });
  };
  return (
    <div className="notes-pane">
      <textarea
        className="notes-input"
        placeholder="클릭하여 슬라이드 노트 추가"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.stopPropagation()}
      />
    </div>
  );
}
