import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { RotateCcw, X } from "lucide-react";
import { hasBackend } from "../ipc.ts";
import { editor } from "../editor/store.ts";

/**
 * 효과 미리 보기: 코어가 만든 완전한 HTML(런타임 + 쓰는 효과 모듈)을 샌드박스 iframe 에 띄운다.
 * 에디터 캔버스는 런타임 JS 없이 정지 화면만 그리므로, 움직이는 효과는 여기서 확인한다.
 * 현재 슬라이드가 첫 장이 아니면 이전 슬라이드에서 전환해 들어오며 재생한다.
 */
export function EffectPreview({ onClose }: { onClose: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!hasBackend) {
      setError("미리 보기는 데스크톱 앱에서만 사용할 수 있습니다.");
      return;
    }
    const s = editor();
    const index = Math.max(0, s.doc?.slides.findIndex((x) => x.id === s.currentSlideId) ?? 0);
    invoke<string>("render_preview")
      .then((h) => setHtml(prepare(h, index)))
      .catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fx-preview-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fx-preview">
        <div className="fx-preview-head">
          <span>효과 미리 보기</span>
          <span className="fx-preview-hint">클릭·→ 다음 단계, Esc 닫기</span>
          <button type="button" className="icon-btn" title="다시 재생" onClick={() => setRun((r) => r + 1)}>
            <RotateCcw size={14} />
          </button>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="fx-preview-body">
          {error && <div className="fx-preview-msg">{error}</div>}
          {!error && !html && <div className="fx-preview-msg">불러오는 중…</div>}
          {html && <iframe key={run} title="효과 미리 보기" sandbox="allow-scripts" srcDoc={html} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 해시 동기화를 끄고, 로드 뒤 현재 슬라이드로 (가능하면 이전 슬라이드에서 전환하며) 이동 */
function prepare(html: string, index: number): string {
  const boot = `<script>addEventListener('load',function(){var d=document.querySelector('.sf-deck');var k=d&&d.__slideflow;if(!k)return;d.focus();var i=${index};if(i>0){k.goTo(i-1,{instant:true});setTimeout(function(){k.goTo(i)},400)}else{k.goTo(0,{force:true})}});</script>`;
  return html.replace('<div class="sf-deck"', '<div class="sf-deck" data-hash="false"').replace("</body>", `${boot}\n</body>`);
}

/** 리본 버튼에서 쓰는 열기/닫기 상태 훅 */
export function usePreview() {
  const [open, setOpen] = useState(false);
  return {
    open: () => setOpen(true),
    node: open ? <EffectPreview onClose={() => setOpen(false)} /> : null,
  };
}
