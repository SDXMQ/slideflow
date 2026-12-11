import { useEffect } from "react";
import { X } from "lucide-react";
import { selectedElements } from "../editor/store.ts";
import { ParagraphDialog } from "../ribbon/tabs/home/paragraph.tsx";
import { LinkForm } from "../ribbon/tabs/insert.tsx";
import { useCanvasMenu } from "./contextMenus.tsx";

/** 우클릭 메뉴의 "단락...", "링크..." 가 여는 대화 상자 */
export function CanvasDialogs() {
  const dialog = useCanvasMenu((m) => m.dialog);
  const close = () => useCanvasMenu.getState().setDialog(null);

  useEffect(() => {
    if (dialog !== "link") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && useCanvasMenu.getState().setDialog(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  if (!dialog) return null;
  const texts = selectedElements().flatMap((e) => (e.content.type === "text" ? [e.content] : []));
  if (dialog === "paragraph") return <ParagraphDialog para={texts[0]?.paragraphs[0]} onClose={close} />;

  const current = texts.flatMap((t) => t.paragraphs.flatMap((p) => p.runs)).find((r) => r.link)?.link ?? "";
  return (
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="ins-modal" role="dialog" aria-label="링크">
        <div className="ins-modal-title">
          <span>링크</span>
          <button type="button" className="icon-btn" title="닫기" onClick={close}>
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body">
          <LinkForm initial={current} onDone={close} />
        </div>
      </div>
    </div>
  );
}
