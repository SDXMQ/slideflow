/**
 * 내보낸 HTML 과 같은 MIT 런타임(runtime/slideflow-runtime.js)을 UI 번들에 넣어 쓴다.
 * 에디터 웹뷰 CSP(script-src 'self')는 인라인/srcdoc/blob 스크립트를 막으므로,
 * iframe 대신 같은 문서 안에서 번들된 런타임으로 덱을 실행한다.
 */
// 발표 중 도구를 먼저: 덱이 만들어질 때 붙는다 (내보낸 HTML 과 같은 순서)
import "../../../runtime/slideflow-tools.js";
import "../../../runtime/slideflow-tools.css";
import "../../../runtime/slideflow-runtime.js";
import { codeDocUrl } from "../editor/codeTemplates.ts";
import { hasBackend } from "../ipc.ts";

// 코드 블록 iframe 은 웹뷰 CSP 가 srcdoc 스크립트를 막으므로 sf-code 프로토콜 문서를 띄운다 (src-tauri serve_code).
// 매번 새 주소라 고친 코드가 바로 반영된다.
if (hasBackend) {
  const windows = /Windows/i.test(navigator.userAgent);
  (window as unknown as { SlideFlowCodeUrl?: (id: string) => string }).SlideFlowCodeUrl = (id) => codeDocUrl(id, windows, Date.now());
}

export interface DeckState {
  index: number;
  step: number;
  steps: number;
  total: number;
  scale: number;
  slideId: string | null;
}

/** 'sf:tool' 이벤트 기록 (다른 창에 그대로 apply) */
export type ToolEvent = { type: string; [k: string]: unknown };

/** 쇼 중 그린 잉크 (스테이지 px) */
export interface ToolInk {
  slideId: string | null;
  strokes: { tool: "pen" | "highlighter"; color: string; width: number; points: [number, number][] }[];
}

/** runtime/slideflow-tools.js (덱에 data-tools="false" 면 없음) */
export interface DeckTools {
  mode(): string;
  setMode(m: "arrow" | "laser" | "pen" | "highlighter" | "eraser" | "zoom"): void;
  blank(color?: "black" | "white" | null): void;
  openOverview(): void;
  closeOverview(): void;
  isOverview(): boolean;
  /** 도구 단축키면 처리하고 true */
  handleKey(e: KeyboardEvent): boolean;
  clearSlide(): void;
  clearAll(): void;
  hasInk(): boolean;
  ink(): ToolInk[];
  apply(ev: ToolEvent): void;
  destroy(): void;
}

export interface ToolOptions {
  /** 다른 창이 조종하는 화면 (입력·도구 모음 없음) */
  mirror?: boolean;
  toolbar?: boolean;
  speakerView?: boolean;
}

export interface Deck {
  tools?: DeckTools;
  slides(): HTMLElement[];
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
  /** false 면 발표 중 도구를 붙이지 않는다 */
  tools?: false | ToolOptions;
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
