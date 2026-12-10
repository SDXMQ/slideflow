import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Footer } from "../../model.ts";
import { applyFooter, effectiveFooter, todayText } from "../../editor/insert.ts";

/** 머리글/바닥글 대화 상자: 날짜, 슬라이드 번호, 바닥글 텍스트. 현재 슬라이드 또는 모든 슬라이드에 적용 */
export function FooterDialog({ onClose, focus }: { onClose: () => void; focus?: "date" | "number" }) {
  const [f, setF] = useState<Footer>(() => {
    const cur = effectiveFooter();
    if (focus === "date") cur.showDate = true;
    if (focus === "number") cur.showSlideNumber = true;
    if (!cur.dateText) cur.dateText = todayText();
    return cur;
  });
  const set = (patch: Partial<Footer>) => setF((x) => ({ ...x, ...patch }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const apply = async (all: boolean) => {
    await applyFooter(f, all);
    onClose();
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal" role="dialog" aria-label="머리글/바닥글">
        <div className="ins-modal-title">
          <span>머리글/바닥글</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body">
          <div className="ins-field-head">슬라이드에 포함할 항목</div>
          <label className="ins-check">
            <input type="checkbox" checked={f.showDate} onChange={(e) => set({ showDate: e.target.checked })} />
            날짜 및 시간
          </label>
          <div className={`ins-sub${f.showDate ? "" : " is-disabled"}`}>
            <label className="ins-radio">
              <input type="radio" checked={f.autoDate} disabled={!f.showDate} onChange={() => set({ autoDate: true })} />
              자동으로 업데이트 <span className="ins-muted">({todayText()})</span>
            </label>
            <label className="ins-radio">
              <input type="radio" checked={!f.autoDate} disabled={!f.showDate} onChange={() => set({ autoDate: false })} />
              직접 입력
              <input
                className="ins-text"
                value={f.dateText}
                disabled={!f.showDate || f.autoDate}
                onChange={(e) => set({ dateText: e.target.value })}
              />
            </label>
          </div>
          <label className="ins-check">
            <input type="checkbox" checked={f.showSlideNumber} onChange={(e) => set({ showSlideNumber: e.target.checked })} />
            슬라이드 번호
          </label>
          <label className="ins-check">
            <input type="checkbox" checked={f.showFooter} onChange={(e) => set({ showFooter: e.target.checked })} />
            바닥글
          </label>
          <div className={`ins-sub${f.showFooter ? "" : " is-disabled"}`}>
            <input
              className="ins-text ins-wide"
              value={f.footerText}
              disabled={!f.showFooter}
              placeholder="바닥글 텍스트"
              onChange={(e) => set({ footerText: e.target.value })}
            />
          </div>
          <label className="ins-check">
            <input type="checkbox" checked={f.hideOnFirst} onChange={(e) => set({ hideOnFirst: e.target.checked })} />
            첫 슬라이드에는 표시 안 함
          </label>
        </div>
        <div className="ins-modal-actions">
          <button type="button" className="ins-btn" onClick={() => apply(false)}>
            현재 슬라이드에 적용
          </button>
          <button type="button" className="ins-btn is-primary" onClick={() => apply(true)}>
            모두 적용
          </button>
          <button type="button" className="ins-btn" onClick={onClose}>
            취소
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
