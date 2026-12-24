import { useEffect } from "react";
import { toggleRunMark, groupSelection, ungroupSelection, copySelection, cutSelection, deleteSelection, duplicateSelection, nudgeSelection, selectAll, addSlide } from "./actions.ts";
import { useSystemPaste } from "./clipboard.ts";
import { openDocument, saveDocument } from "./file.ts";
import { newPresentation } from "../shell/ModePickDialog.tsx";
import { closeBackstage, openBackstage } from "../shell/backstage.ts";
import { currentSlide, editor } from "./store.ts";
import { nextSpellTarget } from "./proofing.ts";

/**
 * 전역 단축키 (DESIGN §10). 입력 칸·텍스트 편집 중에는 무시한다.
 * 다른 탭이 단축키를 더하려면 이 파일의 표에 한 줄 추가한다.
 */
export function useGlobalShortcuts() {
  useSystemPaste();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = editor();
      if (s.show) return;
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // 키를 누르고 있을 때 반복되면 안 되는 한 번짜리 명령 (실행 취소·방향키 이동은 반복 허용)
      // 입력 칸에서는 F5·Ctrl+S/O/N 만 막고 나머지(글자 지우기 등)는 그대로 둔다.
      if (e.repeat && !(ctrl && (key === "z" || key === "y")) && !e.key.startsWith("Arrow")) {
        const global = e.key === "F5" || (ctrl && (key === "s" || key === "o" || key === "n" || key === "p"));
        if (global || (!typing && (ctrl || e.key === "Enter" || e.key === "Delete" || e.key === "Backspace"))) e.preventDefault();
        return;
      }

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
      // 인쇄: 웹뷰 기본 인쇄 대신 파일 → 인쇄 쪽으로 연결
      if (ctrl && key === "p" && !e.shiftKey) {
        e.preventDefault();
        openBackstage("file", "print");
        return;
      }
      if (ctrl && key === "n" && !e.shiftKey) {
        e.preventDefault();
        void newPresentation();
        return;
      }
      if (e.key === "F7") {
        e.preventDefault();
        void nextSpellTarget();
        return;
      }
      if (typing) return;
      // 리본·창의 버튼에 초점이 있으면 Enter·Space 는 그 버튼을 누르는 키다.
      // 메뉴·탭·라디오·슬라이더 안에서는 방향키도 그 컨트롤 몫이다.
      if (!ctrl && (e.key === "Enter" || e.key === " ") && t?.closest?.("button, a[href], summary, [role='button'], [role='menuitem'], [role='tab'], [role='radio'], [role='option'], [role='checkbox']")) return;
      if (e.key.startsWith("Arrow") && t?.closest?.("[role='menu'], [role='menubar'], [role='tablist'], [role='radiogroup'], [role='listbox'], [role='slider']")) return;
      // 파일(백스테이지) 화면이 열려 있으면 뒤에 숨은 캔버스를 건드리지 않는다
      if (document.querySelector(".backstage")) {
        if (e.key === "Escape" && !document.querySelector(".ins-modal-backdrop")) closeBackstage();
        return;
      }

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
        const el = currentSlide(s)?.elements.find((x) => x.id === s.selection[0]);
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
