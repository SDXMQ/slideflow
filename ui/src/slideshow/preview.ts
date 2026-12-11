import { create } from "zustand";
import { currentSlide, editor } from "../editor/store.ts";

/**
 * 캔버스 위 미리 보기 (전환 / 애니메이션). 슬라이드 조각 HTML 로 작은 덱을 만들어
 * 번들된 런타임으로 재생한다. 오버레이는 SlideShow.tsx 의 PreviewOverlay 가 그린다.
 */
export interface PreviewRequest {
  kind: "transition" | "animation";
  /** 덱에 넣을 <section> 조각들 */
  sections: string[];
  /** 고유 키 (같은 버튼을 다시 눌러도 새로 재생) */
  key: number;
  /** 애니메이션: 이 클릭만 재생 (앞 클릭은 끝난 상태로). 0 = 슬라이드 시작 자동 재생만. 없으면 전부 */
  only?: number;
}

interface PreviewState {
  preview: PreviewRequest | null;
  close: () => void;
}

export const usePreview = create<PreviewState>()((set) => ({
  preview: null,
  close: () => set({ preview: null }),
}));

/** 숨긴 슬라이드도 미리 보기에서는 보여야 하므로 data-hidden 을 뗀다 */
const unhide = (html: string) => html.replace(' data-hidden="true"', "");

/** 현재 슬라이드로 들어오는 전환을 재생 (첫 슬라이드면 검은 화면에서) */
export function previewTransition() {
  const s = editor();
  const slide = currentSlide(s);
  if (!s.doc || !slide) return;
  const idx = s.doc.slides.findIndex((x) => x.id === slide.id);
  const prev = idx > 0 ? s.slideHtml[s.doc.slides[idx - 1].id] : '<section class="sf-slide" style="background:#000"></section>';
  usePreview.setState({
    preview: { kind: "transition", sections: [unhide(prev ?? ""), unhide(s.slideHtml[slide.id] ?? "")], key: Date.now() },
  });
}

/** 나머지 요소의 애니메이션 속성을 떼어 낸다 (그 요소들은 제자리에 가만히 보인다) */
export function keepAnimationsOf(html: string, ids: string[]): string {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  tpl.content.querySelectorAll<HTMLElement>(".sf-el").forEach((el) => {
    if (ids.includes(el.dataset.elId ?? "")) return;
    for (const a of [...el.attributes]) if (a.name.startsWith("data-anim")) el.removeAttribute(a.name);
  });
  return tpl.innerHTML;
}

/** 현재 슬라이드의 애니메이션을 처음부터 끝까지 재생 (only: 그 클릭만, onlyEls: 이 요소들의 애니메이션만) */
export function previewAnimations(only?: number, onlyEls?: string[]) {
  const s = editor();
  const slide = currentSlide(s);
  if (!slide) return;
  let html = unhide(s.slideHtml[slide.id] ?? "");
  if (onlyEls?.length) html = keepAnimationsOf(html, onlyEls);
  usePreview.setState({
    preview: { kind: "animation", sections: [html], key: Date.now(), only },
  });
}
