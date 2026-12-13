import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CodeXml, Presentation, X } from "lucide-react";
import { create } from "zustand";
import { newDocument } from "../editor/file.ts";
import { loadAskMode, saveAskMode, type UiMode } from "../editor/mode.ts";
import { editor, useEditor } from "../editor/store.ts";
import type { Element, Theme } from "../model.ts";

/**
 * 새 프레젠테이션을 만들 때 프레젠테이션 모드 / 프론트엔드 모드를 고르는 대화 상자.
 * 모드는 자주 바꾸지 않으니 리본 대신 여기서 고르고, "다시 묻지 않기"를 켜면
 * 그 뒤로는 묻지 않고 지금 모드로 만든다 (파일 → 옵션에서 다시 켤 수 있다).
 */
const useModePick = create<{ resolve: ((m: UiMode | null) => void) | null }>(() => ({ resolve: null }));

/** 모드를 물어서(설정이 켜져 있으면) 고른 모드를 돌려준다. 취소하면 null */
export function pickModeForNew(): Promise<UiMode | null> {
  if (!loadAskMode()) return Promise.resolve(editor().mode);
  return new Promise((resolve) => {
    useModePick.getState().resolve?.(null);
    useModePick.setState({ resolve });
  });
}

/** 모드를 고른 뒤 새 문서를 만든다. 대화 상자를 취소하면 아무것도 하지 않는다 */
export async function newPresentation(template?: { theme?: Theme; elements?: Element[] }): Promise<boolean> {
  const mode = await pickModeForNew();
  if (!mode) return false;
  const ok = await newDocument(template);
  if (ok && mode !== editor().mode) editor().setMode(mode);
  return ok;
}

const CHOICES: { value: UiMode; icon: typeof Presentation; title: string; lines: string[] }[] = [
  {
    value: "presentation",
    icon: Presentation,
    title: "프레젠테이션 모드",
    lines: ["익숙한 슬라이드 편집 흐름으로 프레젠테이션을 만듭니다.", "슬라이드 제작과 발표에 필요한 핵심 기능을 모두 쓸 수 있습니다."],
  },
  {
    value: "frontend",
    icon: CodeXml,
    title: "프론트엔드 모드",
    lines: ["프레젠테이션 모드의 모든 기능에 더해", "id·클래스·CSS, 오토 레이아웃, 컴포넌트, 스크립트로 웹 페이지를 만들고 코드로 내보냅니다."],
  },
];

export function ModePickDialog() {
  const resolve = useModePick((s) => s.resolve);
  const current = useEditor((s) => s.mode);
  const [choice, setChoice] = useState<UiMode>(current);
  const [dontAsk, setDontAsk] = useState(false);

  useEffect(() => {
    if (resolve) {
      setChoice(editor().mode);
      setDontAsk(false);
    }
  }, [resolve]);

  useEffect(() => {
    if (!resolve) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      finish(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!resolve) return null;

  function finish(m: UiMode | null) {
    if (m && dontAsk) saveAskMode(false);
    useModePick.setState({ resolve: null });
    resolve?.(m);
  }

  return createPortal(
    <div className="ins-modal-backdrop mode-pick-backdrop" onPointerDown={(e) => e.target === e.currentTarget && finish(null)}>
      <div className="ins-modal mode-pick" role="dialog" aria-label="새 프레젠테이션 모드 고르기">
        <div className="ins-modal-title">
          <span>어떤 모드로 만들까요?</span>
          <button type="button" className="icon-btn" title="취소" onClick={() => finish(null)}>
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body">
          <div className="mode-pick-cards" role="radiogroup" aria-label="화면 모드">
            {CHOICES.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={choice === c.value}
                className={`mode-pick-card${choice === c.value ? " is-active" : ""}`}
                onClick={() => setChoice(c.value)}
                onDoubleClick={() => finish(c.value)}
              >
                <c.icon size={28} strokeWidth={1.5} />
                <b>{c.title}</b>
                {c.lines.map((l) => (
                  <small key={l}>{l}</small>
                ))}
              </button>
            ))}
          </div>
          <label className="ins-check">
            <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} />
            다시 묻지 않기 <span className="ins-muted">(파일 → 옵션에서 바꿀 수 있습니다)</span>
          </label>
        </div>
        <div className="ins-modal-actions">
          <button type="button" className="ins-btn" onClick={() => finish(null)}>
            취소
          </button>
          <button type="button" className="ins-btn is-primary" autoFocus onClick={() => finish(choice)}>
            만들기
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
