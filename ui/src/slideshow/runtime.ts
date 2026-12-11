/**
 * 내보낸 HTML 과 같은 MIT 런타임(runtime/slideflow-runtime.js)을 UI 번들에 넣어 쓴다.
 * 에디터 웹뷰 CSP(script-src 'self')는 인라인/srcdoc/blob 스크립트를 막으므로,
 * iframe 대신 같은 문서 안에서 번들된 런타임으로 덱을 실행한다.
 */
import "../../../runtime/slideflow-runtime.js";

export interface DeckState {
  index: number;
  step: number;
  steps: number;
  total: number;
  scale: number;
  slideId: string | null;
}

export interface Deck {
  next(): void;
  prev(): void;
  goTo(i: number, o?: { atEnd?: boolean; instant?: boolean; force?: boolean; step?: number }): void;
  first(): void;
  last(): void;
  render(i: number, steps: number): void;
  layout(): void;
  state(): DeckState;
  destroy(): void;
}

export interface DeckOptions {
  keyboard?: boolean;
  clickToAdvance?: boolean;
  hash?: boolean;
  autoAdvance?: boolean;
  sound?: boolean;
  loop?: boolean;
}

interface StepItem {
  start: number;
  duration: number;
  iterations: number;
}

export interface SlideFlowApi {
  version: string;
  init(root: HTMLElement, options?: DeckOptions): Deck;
  buildSteps(slide: Element): { auto: boolean; items: StepItem[] }[];
  playSound(name: string): void;
  fitText(scope: ParentNode): void;
}

export const SlideFlow = (window as unknown as { SlideFlow: SlideFlowApi }).SlideFlow;

/** 단계 하나가 끝나는 시각 (ms) */
export const stepLength = (step: { items: StepItem[] }) =>
  step.items.reduce((m, it) => Math.max(m, it.start + it.duration * (Number.isFinite(it.iterations) ? it.iterations : 1)), 0);
