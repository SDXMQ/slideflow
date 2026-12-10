/**
 * MIT 효과 모듈(runtime/effects)을 UI 번들에 넣는다. 에디터 웹뷰 CSP(script-src 'self')는
 * 인라인 스크립트를 막으므로 내보낸 HTML 처럼 인라인하지 않고 번들로 싣는다.
 *
 * 문서에 새로 생긴 `.sf-deck`(슬라이드 쇼, 캔버스 위 미리 보기 — slideshow/ 가 만든다)에
 * 효과를 자동으로 붙이고, 덱이 사라지면 뗀다. 그래서 slideshow/SlideShow.tsx 를 고치지 않아도
 * 쇼와 미리 보기에서 효과가 재생된다. 에디터 캔버스(덱 없음, 정지 화면)에는 붙지 않는다.
 */
import "../../../runtime/effects/fx-base.js";
import "../../../runtime/effects/ambient.js";
import "../../../runtime/effects/scene3d.js";
import "../../../runtime/effects/motion.js";
import "../../../runtime/effects/text.js";
import "../../../runtime/effects/transitions3d.js";
import "../../../runtime/effects/model3d.js";
import "../../../runtime/effects/interact.js";
import "../../../runtime/effects/ambient.css";
import "../../../runtime/effects/motion.css";
import "../../../runtime/effects/text.css";
import "../../../runtime/effects/transitions3d.css";
import "../../../runtime/effects/model3d.css";
import "../../../runtime/effects/interact.css";

interface SlideFlowFxApi {
  attach(deck: HTMLElement): void;
  detach(deck: HTMLElement): void;
}

const fx = (window as unknown as { SlideFlowFx?: SlideFlowFxApi }).SlideFlowFx;

function decksIn(node: Node): HTMLElement[] {
  if (!(node instanceof HTMLElement)) return [];
  const list = Array.from(node.querySelectorAll<HTMLElement>(".sf-deck"));
  return node.matches(".sf-deck") ? [node, ...list] : list;
}

if (fx && typeof MutationObserver !== "undefined") {
  new MutationObserver((records) => {
    for (const r of records) {
      r.removedNodes.forEach((n) => decksIn(n).forEach((d) => fx.detach(d)));
      // 런타임 초기화(슬라이드를 .sf-stage 로 감쌈) 뒤에 붙도록 한 틱 미룬다
      r.addedNodes.forEach((n) => decksIn(n).forEach((d) => queueMicrotask(() => d.isConnected && fx.attach(d))));
    }
  }).observe(document.body, { childList: true, subtree: true });
}

export {};
