import { useEffect } from "react";
import { useBackstage } from "../shell/backstage.ts";
import { insertElement, paste } from "./actions.ts";
import { choosePasteSource, classifyDroppedFile, normalizePastedText } from "./clipboardUtils.ts";
import { insertPictureFile, textBoxElement } from "./insert.ts";
import { editor } from "./store.ts";

let internalCopyFresh = false;

/** 에디터 내부 복사/잘라내기 직후임을 표시 (Ctrl+V 시 내부 클립보드를 우선한다) */
export function markInternalCopy() {
  internalCopyFresh = true;
}

/** 창 포커스를 잃었거나 입력 칸에서 복사해 내부 클립보드 우선을 푼다 */
export function clearInternalCopy() {
  internalCopyFresh = false;
}

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t instanceof HTMLElement ? t : t instanceof Node ? t.parentElement : null;
  if (!el) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

/** 시스템 클립보드(이미지·텍스트) 및 내부 클립보드 Ctrl+V 처리 */
export function useSystemPaste() {
  useEffect(() => {
    const onBlur = () => clearInternalCopy();
    const onCopy = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) clearInternalCopy();
    };
    const onPaste = (e: ClipboardEvent) => {
      const s = editor();
      if (s.show || s.view !== "normal" || useBackstage.getState().open) return;
      if (document.querySelector(".ins-modal-backdrop")) return;
      if (isTypingTarget(e.target)) return;

      const dt = e.clipboardData;
      const images: File[] = [];
      for (const item of Array.from(dt?.items ?? [])) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (file && classifyDroppedFile(file.name, file.type || item.type) === "image") images.push(file);
      }
      if (images.length === 0) {
        for (const file of Array.from(dt?.files ?? [])) {
          if (classifyDroppedFile(file.name, file.type) === "image") images.push(file);
        }
      }
      const plainText = dt?.getData("text/plain") ?? "";
      const source = choosePasteSource({
        internalCopyFresh,
        hasInternalClipboard: s.clipboard.length > 0,
        hasImage: images.length > 0,
        plainText,
      });

      if (source === "internal") {
        e.preventDefault();
        void paste();
      } else if (source === "image") {
        e.preventDefault();
        void (async () => {
          for (const img of images) await insertPictureFile(img);
        })();
      } else if (source === "text") {
        e.preventDefault();
        const text = normalizePastedText(plainText);
        void insertElement(textBoxElement(undefined, text));
      }
    };

    window.addEventListener("blur", onBlur);
    window.addEventListener("copy", onCopy);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("copy", onCopy);
      window.removeEventListener("paste", onPaste);
    };
  }, []);
}
