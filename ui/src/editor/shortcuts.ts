import { useEffect } from "react";
import { toggleRunMark, groupSelection, ungroupSelection, copySelection, cutSelection, deleteSelection, duplicateSelection, nudgeSelection, paste, selectAll, addSlide } from "./actions.ts";
import { newDocument, openDocument, saveDocument } from "./file.ts";
import { editor } from "./store.ts";

/**
 * 전역 단축키 (DESIGN §10). 입력 칸·텍스트 편집 중에는 무시한다.
 * 다른 탭이 단축키를 더하려면 이 파일의 표에 한 줄 추가한다.
 */
export function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = editor();
      if (s.show) return;
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // 어디서든 동작
      if (e.key === "F5") {
        e.preventDefault();
        s.startShow(e.shiftKey ? "current" : "start");
        return;
      }
      if (ctrl && key === "s") {
        e.preventDefault();
        saveDocument();
        return;
      }
      if (ctrl && key === "o") {
        e.preventDefault();
        openDocument();
        return;
      }
      if (ctrl && key === "n" && !e.shiftKey) {
        e.preventDefault();
        newDocument();
        return;
      }
      if (typing) return;

      const run = (fn: () => unknown) => {
        e.preventDefault();
        fn();
      };
      if (ctrl && key === "z" && !e.shiftKey) return run(() => s.undo());
      if (ctrl && (key === "y" || (key === "z" && e.shiftKey))) return run(() => s.redo());
      if (ctrl && key === "m") return run(() => addSlide());
      if (s.view !== "normal") return;
      if (ctrl && key === "c") return run(copySelection);
      if (ctrl && key === "x") return run(cutSelection);
      if (ctrl && key === "v") return run(() => paste());
      if (ctrl && key === "d") return run(duplicateSelection);
      if (ctrl && key === "a") return run(selectAll);
      if (ctrl && key === "g" && !e.shiftKey) return run(groupSelection);
      if (ctrl && key === "g" && e.shiftKey) return run(ungroupSelection);
      if (ctrl && key === "b") return run(() => toggleRunMark("bold"));
      if (ctrl && key === "i") return run(() => toggleRunMark("italic"));
      if (ctrl && key === "u") return run(() => toggleRunMark("underline"));
      if (e.key === "Delete" || e.key === "Backspace") return run(deleteSelection);
      if (e.key === "Escape") return run(() => s.setSelection([]));
      if (e.key === "Enter" && s.selection.length === 1) {
        const el = s.doc?.slides.find((x) => x.id === s.currentSlideId)?.elements.find((x) => x.id === s.selection[0]);
        if (el?.content.type === "text") return run(() => s.setEditingText(el.id));
      }
      const step = e.shiftKey ? 10 : 1;
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      if (arrows[e.key] && s.selection.length) return run(() => nudgeSelection(...arrows[e.key]));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
