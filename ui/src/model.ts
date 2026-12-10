/**
 * 코어 문서 모델의 TS 미러 (원본: crates/slideflow-core/src/model.rs).
 * JSON 필드는 camelCase, 열거형은 "type" 태그. 코어를 바꾸면 여기도 같이 바꾼다.
 */

export type Id = string;
export type Color = string;

export interface Presentation {
  meta: Meta;
  theme: Theme;
  assets: Asset[];
  slides: Slide[];
  /** 모든 슬라이드의 기본 머리글/바닥글 (슬라이드별 footer 가 우선) */
  footer?: Footer;
}

export interface Meta {
  title: string;
  schemaVersion: number;
  size: { width: number; height: number };
  idCounter: number;
}

export interface Theme {
  colors: Color[];
  fonts: { heading: FontRef; body: FontRef };
  background: Background;
}

export interface FontRef {
  family: string;
  cssUrl?: string;
  fallback: string[];
}

export interface Asset {
  id: Id;
  kind: "image" | "font" | "video" | "audio";
  path: string;
  mime: string;
  hash: string;
  width?: number;
  height?: number;
}

export interface Slide {
  id: Id;
  background?: Background;
  transition: Transition;
  notes: string;
  elements: Element[];
  /** 이 슬라이드만의 머리글/바닥글. 없으면 Presentation.footer */
  footer?: Footer;
  /** 슬라이드 메모 (내보낸 HTML 소스에 주석으로만 남는다). 비어 있으면 생략됨 */
  memos?: Memo[];
  /** 상시(앰비언트) 배경 효과. 없으면 생략됨 */
  ambient?: AmbientEffect;
}

export interface Memo {
  id: Id;
  text: string;
  author?: string;
  /** ISO 8601 */
  createdAt?: string;
}

export interface GradientStop {
  color: Color;
  offset: number;
}

export type Background =
  | { type: "solid"; color: Color }
  | { type: "linearGradient"; angle: number; stops: GradientStop[] }
  | { type: "image"; assetId: Id };

export type TransitionKind = "none" | "fade" | "slide" | "zoom" | "morph" | "cube" | "flip3d" | "tilt";
export type Easing = "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out";

export interface Transition {
  kind: TransitionKind;
  durationMs: number;
  easing: Easing;
}

export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 도, 시계 방향 */
  rotation: number;
}

export interface Element {
  id: Id;
  frame: Frame;
  style: Style;
  effects: Effect[];
  animations: Animation[];
  content: Content;
}

export interface Style {
  fill: Fill;
  border?: Border;
  radius: number;
  shadow?: Shadow;
  opacity: number;
  blur: number;
  backdropBlur: number;
}

export type Fill =
  | { type: "none" }
  | { type: "solid"; color: Color }
  | { type: "linearGradient"; angle: number; stops: GradientStop[] };

export interface Border {
  width: number;
  color: Color;
  style: "solid" | "dashed" | "dotted";
}

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: Color;
}

export type Effect =
  | { type: "glass"; tint: Color; blur: number }
  | { type: "neon"; color: Color; size: number }
  | { type: "gradientText"; angle: number; stops: GradientStop[] }
  | { type: "textOutline"; color: Color; width: number }
  | { type: "textShadow"; x: number; y: number; blur: number; color: Color }
  // ---- JS 효과 (runtime/effects) ----
  | { type: "motion"; kind: MotionKind; speed: number; amount: number; color?: Color }
  | { type: "textEffect"; kind: TextEffectKind; staggerMs: number; durationMs: number }
  | { type: "drawOn"; durationMs: number }
  | { type: "keyframes"; durationMs: number; repeat: boolean; easing: Easing; frames: MotionKeyframe[] }
  | { type: "motionPath"; points: [number, number][]; durationMs: number; repeat: boolean; autoRotate: boolean; easing: Easing }
  | { type: "morphKey"; key: string }
  | { type: "tilt"; maxDeg: number }
  | { type: "extrude"; depth: number; color: Color; spin: boolean };

export type MotionKind = "float" | "pulse" | "glow" | "spin" | "sway";
export type TextEffectKind = "split-letters" | "split-words" | "typewriter" | "scramble" | "count-up";

/** 키프레임 하나. offset 0..1, x/y 는 원래 위치 기준 이동량(px), rotate 는 도 */
export interface MotionKeyframe {
  offset: number;
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
}

export type AmbientKind =
  | "gradient"
  | "aurora"
  | "mesh"
  | "dots"
  | "snow"
  | "bokeh"
  | "stars"
  | "confetti"
  | "grain"
  | "shapes3d"
  | "particles3d";

export interface AmbientEffect {
  kind: AmbientKind;
  /** 비어 있으면 종류별 기본 색 */
  colors: Color[];
  /** 배속 (1 = 기본) */
  speed: number;
  /** 0..1 */
  density: number;
  grain?: boolean;
  parallax?: boolean;
}

export type AnimPreset =
  | "fade-in"
  | "slide-in-left"
  | "slide-in-right"
  | "slide-in-up"
  | "slide-in-down"
  | "zoom-in"
  | "blur-in"
  | "typewriter";
export type AnimTrigger = "on-click" | "with-previous" | "after-previous";

export interface Animation {
  preset: AnimPreset;
  trigger: AnimTrigger;
  delayMs: number;
  durationMs: number;
  easing: Easing;
}

export type ShapeKind =
  | "rect"
  | "ellipse"
  | "roundRect"
  | "triangle"
  | "rightTriangle"
  | "diamond"
  | "pentagon"
  | "hexagon"
  | "octagon"
  | "star5"
  | "arrowRight"
  | "arrowLeft"
  | "arrowUp"
  | "arrowDown"
  | "chevron"
  | "parallelogram"
  | "trapezoid"
  | "plus"
  | "heart"
  | "speechBubble"
  | "line";

export type Content =
  | ({ type: "text" } & TextContent)
  | { type: "shape"; shape: ShapeKind }
  | { type: "image"; assetId: Id; alt: string }
  | { type: "ink"; viewWidth: number; viewHeight: number; strokes: Stroke[] }
  /** 선 아이콘 (24x24 viewBox, 허용된 SVG 도형만) */
  | { type: "icon"; name: string; nodes: SvgNode[]; color: Color; strokeWidth: number }
  | { type: "video"; assetId: Id; media: MediaOptions }
  | { type: "audio"; assetId: Id; media: MediaOptions };

export interface SvgNode {
  tag: string;
  attrs: Record<string, string>;
}

export interface MediaOptions {
  /** 슬라이드가 나타나면 자동 재생 */
  autoplay: boolean;
  loop: boolean;
}

export interface Footer {
  showDate: boolean;
  dateText: string;
  /** 발표 시 현재 날짜로 바꿈 */
  autoDate: boolean;
  showSlideNumber: boolean;
  showFooter: boolean;
  footerText: string;
  /** 첫 슬라이드에는 표시 안 함 */
  hideOnFirst: boolean;
}

/** 잉크 획. points 는 [x, y] (잉크 view 좌표, 0..viewWidth × 0..viewHeight) */
export interface Stroke {
  points: [number, number][];
  color: Color;
  width: number;
  opacity: number;
  highlighter?: boolean;
}

export interface TextContent {
  paragraphs: Paragraph[];
  verticalAlign: "top" | "middle" | "bottom";
}

export type TextAlign = "left" | "center" | "right" | "justify";

export interface Paragraph {
  runs: Run[];
  align: TextAlign;
  list?: "bullet" | "ordered";
}

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: Color;
  /** px (스테이지 기준) */
  size?: number;
  font?: string;
  link?: string;
}

/** 코어 Command (crates/slideflow-core/src/command.rs). 자주 쓰는 것만 타입을 좁혀 둔다. */
export type Command =
  | { type: "insertSlide"; index?: number | null; slide: Slide }
  | { type: "deleteSlide"; slideId: Id }
  | { type: "moveSlide"; slideId: Id; toIndex: number }
  | { type: "setSlideBackground"; slideId: Id; background?: Background | null }
  | { type: "setSlideTransition"; slideId: Id; transition: Transition }
  | { type: "setSlideNotes"; slideId: Id; notes: string }
  | { type: "insertElement"; slideId: Id; index?: number | null; element: Element }
  | { type: "deleteElement"; elementId: Id }
  | { type: "setFrames"; frames: [Id, Frame][] }
  | { type: "setZIndex"; elementId: Id; index: number }
  | { type: "setStyle"; elementId: Id; style: Style }
  | { type: "setEffects"; elementId: Id; effects: Effect[] }
  | { type: "setAnimations"; elementId: Id; animations: Animation[] }
  | { type: "setTextContent"; elementId: Id; content: TextContent }
  | { type: "batch"; commands: Command[] }
  | { type: "addMemo"; slideId: Id; index?: number | null; memo: Memo }
  | { type: "updateMemo"; slideId: Id; memo: Memo }
  | { type: "deleteMemo"; slideId: Id; memoId: Id }
  | { type: "setSlideFooter"; slideId: Id; footer?: Footer | null }
  | { type: "setDeckFooter"; footer?: Footer | null }
  | { type: "setSlideAmbient"; slideId: Id; ambient?: AmbientEffect | null }
  /** 다른 스레드가 코어에 추가한 커맨드도 보낼 수 있게 열어 둔다 */
  | ({ type: string } & Record<string, unknown>);

export const defaultStyle = (): Style => ({
  fill: { type: "none" },
  radius: 0,
  opacity: 1,
  blur: 0,
  backdropBlur: 0,
});

export const emptySlide = (): Slide => ({
  id: "",
  transition: { kind: "none", durationMs: 500, easing: "ease-out" },
  notes: "",
  elements: [],
});

/** 문서 객체 깊은 복사 (커맨드 페이로드를 만들 때 원본을 건드리지 않도록) */
export const clone = <T,>(v: T): T => structuredClone(v);
