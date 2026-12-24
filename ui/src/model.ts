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
  /** 슬라이드 쇼 설정 */
  show: ShowSettings;
  /** 문서 글꼴 (웹 글꼴·가져온 파일·PC 글꼴) */
  fonts?: DocFont[];
  /** 슬라이드 마스터(맨 앞)와 레이아웃들 */
  layouts?: Slide[];
  /** 프론트엔드 모드: 문서 스타일시트 (편집 화면·내보낸 웹 모두 적용) */
  stylesheet?: string;
  /** 구역 (슬라이드 묶음). 없으면 구역 없음 */
  sections?: Section[];
  /** 프론트엔드 모드: 디자인 토큰 (색·글꼴·간격 CSS 변수) */
  tokens?: DesignToken[];
  /** 프론트엔드 모드: 반응형 중단점 (태블릿 → 모바일 순) */
  breakpoints?: Breakpoint[];
  /** 프론트엔드 모드: 사용자 스크립트 (내보낸 웹의 js/app.js) */
  script?: string;
}

export type BreakpointKind = "tablet" | "mobile";
/** 화면 너비가 maxWidth px 이하이면 스테이지를 width×height 로 바꾸고 재정의를 적용한다 */
export interface Breakpoint {
  kind: BreakpointKind;
  maxWidth: number;
  width: number;
  height: number;
}
/** 중단점별 요소 재정의 (없는 값은 태블릿 → 데스크톱 값을 따른다) */
export interface ResponsiveStyle {
  breakpoint: BreakpointKind;
  frame?: Frame;
  hidden?: boolean;
  css?: string;
}

export type TokenKind = "color" | "font" | "spacing";
/** 디자인 토큰. 색·글꼴은 요소 값에 `var(--이름)` 으로 쓰고, 간격은 오토 레이아웃에 이름으로 연결한다 */
export interface DesignToken {
  name: string;
  kind: TokenKind;
  /** 색: CSS 색, 글꼴: 글꼴 이름, 간격: px 숫자 */
  value: string;
}
/** 오토 레이아웃 간격·여백에 연결한 간격 토큰 이름 */
export interface LayoutTokens {
  gap?: string;
  crossGap?: string;
  padding?: string;
}

/** 구역: first 슬라이드부터 다음 구역 앞까지 */
export interface Section {
  id: Id;
  name: string;
  first: Id;
}

/** 슬라이드 또는 레이아웃(마스터 포함) */
export function findSlide(doc: Presentation | null | undefined, id: Id | null | undefined): Slide | undefined {
  if (!doc || !id) return undefined;
  return doc.slides.find((s) => s.id === id) ?? doc.layouts?.find((s) => s.id === id);
}

export type FontSource = "web" | "file" | "system";
export interface DocFont {
  family: string;
  source: FontSource;
  cssUrl?: string | null;
  files?: { assetId: Id; weight: number; italic: boolean }[];
  fallback?: string[];
}

export interface CustomShow {
  id: Id;
  name: string;
  slideIds: Id[];
}

export type ShowKind = "speaker" | "window" | "kiosk";

export interface ShowSettings {
  /** 마지막 다음에 처음으로, Esc 까지 반복 */
  loopUntilEsc: boolean;
  /** 화면비가 다른 화면에서 보는 방식 (없으면 letterbox) */
  fit?: StageFit;
  /** 발표 중 도구(레이저·펜·검은 화면·모든 슬라이드 보기)를 쇼와 내보낸 HTML 에 넣는다 (없으면 켬) */
  tools?: boolean;
  /** 펜 기본 색 (없으면 빨강) */
  penColor?: Color;
  /** 레이저 포인터 색 (없으면 빨강) */
  laserColor?: Color;
  /** 쇼 진행 형식 (발표자 / 창 / 키오스크) */
  kind?: ShowKind;
  /** 슬라이드 범위 시작 (1부터, 없으면 1) */
  slideFrom?: number;
  /** 슬라이드 범위 끝 (1부터, 없으면 마지막) */
  slideTo?: number;
  /** 활성 사용자 지정 쇼 id */
  activeCustomShow?: Id;
  /** 녹음 설명 없이 실행 */
  withoutNarration?: boolean;
  /** 애니메이션 없이 실행 */
  withoutAnimation?: boolean;
  /** 시간 사용(자동 넘김) */
  useTimings?: boolean;
  /** 미디어 컨트롤 막대 표시 */
  showMediaControls?: boolean;
  /** 사용자 지정 쇼 목록 */
  customShows?: CustomShow[];
}

/** letterbox: 슬라이드 비율 그대로 검은 여백 / fill: 화면을 채우고 요소는 위치 기준대로 */
export type StageFit = "letterbox" | "fill";

export type AnchorX = "left" | "center" | "right" | "stretch";
export type AnchorY = "top" | "middle" | "bottom" | "stretch";
/** 화면 채우기로 볼 때 붙일 가장자리. 없으면 절대 위치 (가운데 영역) */
export interface Anchor {
  x: AnchorX;
  y: AnchorY;
}

export interface Meta {
  title: string;
  schemaVersion: number;
  minReaderVersion?: number;
  size: { width: number; height: number };
  idCounter: number;
  lang?: string;
  author?: string;
  subject?: string;
  keywords?: string[];
  category?: string;
  finalized?: boolean;
  readOnly?: boolean;
  passwordHash?: string;
}

export interface MetaProperties {
  title: string;
  author?: string;
  subject?: string;
  keywords?: string[];
  category?: string;
  finalized?: boolean;
  readOnly?: boolean;
  passwordHash?: string;
}

export interface Theme {
  colors: Color[];
  fonts: { heading: FontRef; body: FontRef };
  background: Background;
  /** 테마 갤러리 이름 (없으면 사용자 지정) */
  name?: string;
}

export interface FontRef {
  family: string;
  cssUrl?: string;
  fallback: string[];
}

export interface Asset {
  id: Id;
  kind: "image" | "font" | "video" | "audio" | "model";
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
  /** 슬라이드 숨기기 (쇼·내보내기 탐색에서 건너뜀) */
  hidden?: boolean;
  /** 이 슬라이드만의 머리글/바닥글. 없으면 Presentation.footer */
  footer?: Footer;
  /** 슬라이드 메모 (내보낸 HTML 소스에 주석으로만 남는다). 비어 있으면 생략됨 */
  memos?: Memo[];
  /** 상시(앰비언트) 배경 효과. 없으면 생략됨 */
  ambient?: AmbientEffect;
  /** 요소 그룹 (함께 선택·이동·크기 조절). 비어 있으면 생략됨 */
  groups?: Id[][];
  /** 따르는 레이아웃 id */
  layout?: Id;
  /** 배경 그래픽 숨기기 */
  hideMaster?: boolean;
  /** 레이아웃 이름 (레이아웃·마스터) */
  name?: string;
}

export interface MemoReply {
  id: Id;
  text: string;
  author?: string;
  /** ISO 8601 */
  createdAt?: string;
}

export interface Memo {
  id: Id;
  text: string;
  author?: string;
  /** ISO 8601 */
  createdAt?: string;
  resolved?: boolean;
  replies?: MemoReply[];
  elementId?: Id;
}

export interface GradientStop {
  color: Color;
  offset: number;
}

export type Background =
  | { type: "solid"; color: Color }
  | { type: "linearGradient"; angle: number; stops: GradientStop[]; shape?: GradientShape }
  | { type: "image"; assetId: Id };

/** 그라데이션 모양: 선형(기본) / 방사형(가운데에서 바깥으로) */
export type GradientShape = "linear" | "radial";

export type TransitionKind =
  | "none" | "fade" | "slide" | "zoom" | "wipe" | "cover" | "reveal" | "flip" | "blur" | "morph" | "cube" | "flip3d" | "tilt"
  | "split" | "flash" | "random-bars" | "shape" | "doors" | "gallery"
  // 동적 콘텐츠: 배경은 그대로, 요소만 움직임
  | "pan" | "ferris" | "conveyor" | "rotate" | "window" | "orbit" | "fly-through";
/** 새 슬라이드가 들어오는 쪽 */
export type TransitionDirection = "from-right" | "from-left" | "from-bottom" | "from-top";
export type TransitionSound = "none" | "chime" | "click" | "whoosh" | "pop" | "bell";
export type Easing = "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out";

export interface Transition {
  kind: TransitionKind;
  durationMs: number;
  easing: Easing;
  direction: TransitionDirection;
  sound: TransitionSound;
  /** 화면 전환: 마우스를 클릭할 때 */
  advanceOnClick: boolean;
  /** 화면 전환: 다음 시간 후 (ms) */
  advanceAfterMs?: number | null;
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
  /** 클릭·마우스 올리기 동작 (쇼·내보낸 HTML) */
  interactions?: Interaction[];
  /** 처음에 숨겨 두고 인터랙션으로 보인다 */
  startHidden?: boolean;
  /** 화면 채우기 위치 기준 */
  anchor?: Anchor | null;
  /** 개체 틀 (레이아웃의 같은 종류·번호와 이어짐) */
  placeholder?: Placeholder;
  /** 가로세로 비율 고정 (크기 조절 때 비율 유지) */
  lockAspect?: boolean;
  /** 개체 잠금: 캔버스에서 옮기기·크기 조절·회전 막기 */
  locked?: boolean;
  /** 사용자 지정 개체 이름 (선택 창·애니메이션 창 표시용) */
  name?: string;
  /** 개체 숨기기 (선택 창 눈 아이콘: 편집 화면·내보내기·쇼에서 숨김) */
  hidden?: boolean;
  /** 프론트엔드 모드: HTML id·클래스·요소 CSS */
  web?: WebProps;
}

export type PlaceholderKind = "title" | "subtitle" | "body" | "picture";
export interface Placeholder {
  kind: PlaceholderKind;
  index: number;
}

/** 프론트엔드 모드 웹 속성 (코어 model::WebProps) */
export interface WebProps {
  htmlId?: string;
  classes?: string[];
  /** 이 요소에만 적용할 CSS 선언 (인라인 스타일 끝에 붙는다) */
  css?: string;
  /** 오토 레이아웃 프레임 안에서의 너비·높이 방식 */
  item?: LayoutItem;
  /** 재사용 컴포넌트 연결 (바꾸는 건 setComponent 커맨드만) */
  component?: ComponentRef;
  /** 반응형 재정의 (바꾸는 건 setResponsive·setResponsiveFrames 커맨드만) */
  responsive?: ResponsiveStyle[];
  /** 마우스를 올리거나 초점이 왔을 때 더할 CSS 선언 */
  hoverCss?: string;
  /** 누르고 있는 동안 더할 CSS 선언 */
  activeCss?: string;
}

/** 재사용 컴포넌트 (코어 components.rs). 원본을 고치면 인스턴스가 따라 바뀐다 */
export type ComponentOverride = "style" | "effects" | "content" | "web" | "size" | "position";
export type ComponentRef =
  | { type: "main"; name: string }
  | { type: "instance"; main: Id; overrides?: ComponentOverride[] }
  | { type: "part"; source: Id; overrides?: ComponentOverride[] };

/** 오토 레이아웃 (코어 model::AutoLayout, 계산은 layout.rs) */
export type SizeMode = "fixed" | "hug" | "fill";
export interface LayoutItem {
  width?: SizeMode;
  height?: SizeMode;
}
export type LayoutMode = "none" | "row" | "column" | "grid";
export type LayoutJustify = "start" | "center" | "end" | "spaceBetween";
export type LayoutAlign = "start" | "center" | "end";
export interface AutoLayout {
  mode: LayoutMode;
  gap: number;
  crossGap: number;
  /** [위, 오른쪽, 아래, 왼쪽] */
  padding: [number, number, number, number];
  justify: LayoutJustify;
  align: LayoutAlign;
  wrap?: boolean;
  columns: number;
  tokens?: LayoutTokens;
}
export interface FrameContent {
  layout: AutoLayout;
  /** 자식 요소 id (같은 슬라이드, 늘어놓는 순서) */
  children?: Id[];
  clip?: boolean;
}

export type InteractionTrigger = "click" | "hover";
export type InteractionAction =
  | { type: "show"; targets: Id[] }
  | { type: "hide"; targets: Id[] }
  | { type: "toggle"; targets: Id[] }
  | { type: "play"; target: Id; preset: AnimPreset }
  | { type: "goToSlide"; slideId: Id }
  | { type: "nextSlide" }
  | { type: "prevSlide" }
  | { type: "openLink"; url: string }
  /** 사용자 스크립트에서 SlideFlow.on(name, fn) 으로 등록한 함수 (내보낸 웹에서만) */
  | { type: "script"; name: string };
export interface Interaction {
  trigger: InteractionTrigger;
  action: InteractionAction;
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
  | { type: "linearGradient"; angle: number; stops: GradientStop[]; shape?: GradientShape }
  /** 그림 채우기 (도형·텍스트 상자) */
  | { type: "image"; assetId: Id; fit?: ImageFit };

/** 그림 자르기: 원본 너비·높이에 대한 비율로 각 변에서 잘라 낼 만큼 (음수 = 바깥 빈 곳) */
export interface ImageCrop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 그림 채우기 맞춤: 잘라서 채우기 / 전체 보이기 / 늘이기 */
export type ImageFit = "cover" | "contain" | "stretch";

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
  | { type: "extrude"; depth: number; color: Color; spin: boolean }
  /** 반사: 아래쪽에 비친 모습 (opacity·size 0~1, gap px) */
  | { type: "reflection"; opacity: number; size: number; gap?: number }
  // ---- 그림 보정 (그림 서식 탭): <img> 에 CSS filter ----
  | { type: "pictureAdjust"; brightness?: number; contrast?: number; saturation?: number; hue?: number; recolor?: Recolor | null };

/** 그림 다시 칠하기 */
export type Recolor = "grayscale" | "sepia" | "blackWhite" | "washout" | "invert";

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
  | "typewriter"
  | "fade-out"
  | "slide-out-left"
  | "slide-out-right"
  | "slide-out-up"
  | "slide-out-down"
  | "zoom-out"
  | "blur-out"
  | "pulse"
  | "shake"
  | "glow"
  | "spin"
  | "grow"
  | "fill-color"
  | "font-color"
  | "transparency"
  | "underline"
  | "wave"
  | "line-color"
  | "object-color"
  | "complementary-color"
  | "brush-color"
  | "bold-reveal"
  | "move-to"
  | "appear"
  | "wipe-in-left"
  | "wipe-in-right"
  | "wipe-in-up"
  | "wipe-in-down"
  | "split-in"
  | "wheel-in"
  | "grow-turn-in"
  | "swivel-in"
  | "bounce-in"
  | "float-in"
  | "rise-up"
  | "disappear"
  | "wipe-out-left"
  | "wipe-out-right"
  | "wipe-out-up"
  | "wipe-out-down"
  | "split-out"
  | "wheel-out"
  | "shrink-turn-out"
  | "swivel-out"
  | "bounce-out"
  | "float-out"
  | "sink-down"
  | "teeter"
  | "color-pulse"
  | "bold-flash"
  | "darken"
  | "lighten"
  | "desaturate"
  | "grow-shrink";
export type AnimTrigger = "on-click" | "with-previous" | "after-previous";

export interface Animation {
  preset: AnimPreset;
  trigger: AnimTrigger;
  delayMs: number;
  durationMs: number;
  easing: Easing;
  /** 슬라이드 안 재생 순서 키 (요소를 가로지름). 정렬: (order, 요소 z 순서, 요소 안 인덱스) */
  order: number;
  /** move-to: 옮겨 갈 상태 (원래 자리 기준) */
  to?: MoveTarget;
  /** 채우기 색·글꼴 색 강조의 색 */
  color?: Color;
  /** 투명 강조의 정도 (0~1) */
  amount?: number;
  /** 텍스트 재생 단위: 하나의 개체로(기본) / 단락별로 / 단어 단위 / 글자 단위 */
  sequence?: AnimSequence;
  /** 반복 횟수 (2 이상) */
  repeat?: number;
  /** 다음 클릭할 때까지 / 슬라이드 끝까지 반복 (repeat 보다 우선) */
  repeatUntil?: RepeatUntil;
  /** 재생 후 되감기 */
  rewind?: boolean;
  /** 애니메이션 후: 숨기기 / 다음 클릭 시 숨기기 / 색 흐리게 */
  after?: AfterAnim;
  /** after = dim 일 때 색 */
  dimColor?: Color;
  /** 트리거: 이 요소를 누를 때 재생 (클릭 순서에서 빠짐) */
  triggerEl?: Id;
  /** 단어·글자 단위 간격 (재생 시간 대비 0~1, 기본 0.1) */
  stagger?: number;
  /** 미디어 책갈피 도달 시 자동 실행 트리거 (있으면 일반 클릭 순서에서 제외) */
  bookmarkTrigger?: BookmarkTrigger;
  /** 애니메이션 시작 시 함께 재생할 소리 */
  sound?: TransitionSound;
  /** 단락별 순서를 마지막부터 거꾸로 재생 */
  reverseOrder?: boolean;
}

export interface BookmarkTrigger {
  mediaId: Id;
  bookmarkId: Id;
}

export type AnimSequence = "as-one" | "by-paragraph" | "by-word" | "by-letter";
export type RepeatUntil = "next-click" | "end-of-slide";
export type AfterAnim = "hide" | "hide-on-click" | "dim";

/** 움직임 도착 상태. 원래 자리·크기·각도 기준 (x/y: 중심 이동량 px, scale: 배율, rotate: 더 돌릴 각도) */
export interface MoveTarget {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotate: number;
  opacity: number;
}

/** 도형 종류 (camelCase). 목록·이름은 shapes/catalog.ts, 모양은 코어 export/shapes.rs */
export type ShapeKind = string;

export type Content =
  | ({ type: "text" } & TextContent)
  /** adjust: 도형별 조절값 (곡률·화살촉 등, 비면 기본값) */
  | { type: "shape"; shape: ShapeKind; adjust?: number[]; flipH?: boolean; flipV?: boolean }
  /** 사용자 경로 도형 (자유형·점 편집·도형 병합). 좌표는 frame 기준 비율 0~1 */
  | ({ type: "path" } & PathContent)
  | { type: "image"; assetId: Id; alt: string; crop?: ImageCrop; mask?: ShapeKind; decorative?: boolean }
  | { type: "ink"; viewWidth: number; viewHeight: number; strokes: Stroke[] }
  /** 선 아이콘 (24x24 viewBox, 허용된 SVG 도형만) */
  | { type: "icon"; name: string; nodes: SvgNode[]; color: Color; strokeWidth: number }
  | { type: "video"; assetId: Id; media: MediaOptions }
  | { type: "audio"; assetId: Id; media: MediaOptions }
  | ({ type: "table" } & TableContent)
  | ({ type: "chart" } & ChartContent)
  | ({ type: "diagram" } & DiagramContent)
  | ({ type: "equation" } & EquationContent)
  | ({ type: "model3d" } & Model3dContent)
  /** 프론트엔드 모드 프레임 (div 컨테이너, 오토 레이아웃) */
  | ({ type: "frame" } & FrameContent)
  /** 확대/축소: 다른 슬라이드(구역)의 축소판. 쇼에서 누르면 확대해 가고 다 보면 돌아온다 */
  | ({ type: "zoom" } & ZoomContent)
  /** 카메오: 발표자 실시간 카메라 피드 */
  | ({ type: "cameo" } & CameoContent)
  /** 코드 블록: 사용자 HTML·CSS·JS 를 쇼·내보낸 HTML 에서 격리된 iframe 으로 실행 (편집 화면은 자리 표시) */
  | ({ type: "code" } & CodeContent);

/** 코드 블록 개체. js 는 module 스크립트로 돈다. libraries: editor/codeTemplates.ts CODE_LIBRARIES 의 id */
export interface CodeContent {
  html: string;
  css: string;
  js: string;
  libraries?: string[];
  /** 쇼에서 마우스·키를 코드가 받는다. false 면 누르면 슬라이드가 넘어간다 */
  interactive: boolean;
  /** 편집 화면 자리 표시에 보이는 이름 */
  name?: string;
}

/** 발표자 카메라(카메오) 개체 */
export interface CameoContent {
  shape?: ShapeKind | null;
  mirror?: boolean;
  autoplay?: boolean;
}

/** 경로 꼭짓점 (frame 기준 비율). cin·cout: 들어오는·나가는 곡선 핸들 (없으면 직선) */
export interface PathNode {
  x: number;
  y: number;
  cin?: [number, number];
  cout?: [number, number];
  /** 부드러운 점: 한쪽 핸들을 끌면 반대쪽도 일직선 */
  smooth?: boolean;
}

export interface SubPath {
  nodes: PathNode[];
  closed: boolean;
}

export interface PathContent {
  subpaths: SubPath[];
  /** 짝홀 채우기 (겹친 부분을 구멍으로) */
  evenodd?: boolean;
}

/** 확대/축소 개체 */
export interface ZoomContent {
  /** 확대해 갈 슬라이드 (구역 확대면 구역의 첫 슬라이드) */
  slideId: Id;
  /** 구역 끝까지 보여 준 뒤 돌아오기 */
  section?: boolean;
  /** 다 보면 이 슬라이드로 돌아오기 */
  returnToZoom: boolean;
}

/** 3D 모델 (glb·obj·stl 에셋). 편집 화면은 정지 그림, 슬라이드 쇼는 돌려 볼 수 있다 */
export interface Model3dContent {
  assetId: Id;
  posterAssetId?: Id | null;
  /** 도 */
  yaw: number;
  /** 도, -89~89 */
  pitch: number;
  zoom: number;
  autoRotate: boolean;
  /** 초당 도 */
  rotateSpeed: number;
  interactive: boolean;
  color?: Color | null;
}

/** 수식 (LaTeX, 내보낼 때 MathML) */
export interface EquationContent {
  latex: string;
  color?: Color | null;
  fontSize: number;
  align: TextAlign;
}

export type DiagramLayout = "process" | "chevron" | "cycle" | "hierarchy" | "list" | "pyramid" | "funnel" | "venn" | "radial" | "timeline";
export type DiagramPalette = "accent" | "gradient" | "colorful" | "outline";

/** 다이어그램. 항목은 개요처럼 한 줄씩, level = 들여쓰기 */
export interface DiagramContent {
  layout: DiagramLayout;
  items: { text: string; level: number }[];
  palette: DiagramPalette;
  color?: Color | null;
  /** 없으면 자동 */
  fontSize?: number | null;
}

export type ChartKind = "column" | "stackedColumn" | "bar" | "stackedBar" | "line" | "area" | "pie" | "doughnut";
export type LegendPosition = "none" | "top" | "bottom" | "right";

export interface ChartSeries {
  name: string;
  /** 빈 칸은 null */
  values: (number | null)[];
  color?: Color | null;
}

/** 차트 (정적 SVG 로 렌더). 원형·도넛은 첫 계열만 쓴다 */
export interface ChartContent {
  kind: ChartKind;
  categories: string[];
  series: ChartSeries[];
  title: string;
  legend: LegendPosition;
  dataLabels: boolean;
  gridlines: boolean;
  fontSize: number;
  textColor?: Color | null;
  /** 슬라이드가 나타날 때 막대가 자라는 등의 효과 */
  animate: boolean;
}

export interface TableCell {
  /** 일반 텍스트 (\n 줄바꿈) */
  text: string;
  /** 셀 병합: 오른쪽으로 차지하는 열 수 (없거나 1 = 병합 안 함) */
  colSpan?: number;
  /** 셀 병합: 아래로 차지하는 행 수 */
  rowSpan?: number;
  bold?: boolean;
  italic?: boolean;
  align: TextAlign;
  fill?: Color | null;
  color?: Color | null;
}

export interface TableRow {
  /** 행 높이 비율 */
  height: number;
  cells: TableCell[];
}

/** 표. 열 너비·행 높이는 비율 */
export interface TableContent {
  columns: number[];
  rows: TableRow[];
  headerRow: boolean;
  bandedRows: boolean;
  firstColumn: boolean;
  accent?: Color | null;
  fontSize: number;
  textColor?: Color | null;
  borderColor?: Color | null;
}

export interface SvgNode {
  tag: string;
  attrs: Record<string, string>;
}

export type MediaStart = "on-click" | "auto" | "in-sequence";

export interface MediaBookmark {
  id: string;
  label?: string;
  timeMs: number;
}

export interface MediaOptions {
  /** 슬라이드가 나타나면 자동 재생 */
  autoplay: boolean;
  loop: boolean;
  start?: MediaStart;
  trimStartMs?: number;
  trimEndMs?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  volume?: number;
  muted?: boolean;
  playAcrossSlides?: boolean;
  hideWhileNotPlaying?: boolean;
  rewindAfterPlay?: boolean;
  bookmarks?: MediaBookmark[];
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

export type TextDirection = "horizontal" | "vertical" | "rotate90" | "rotate270";

export interface TextContent {
  paragraphs: Paragraph[];
  verticalAlign: "top" | "middle" | "bottom";
  /** 텍스트 상자 안쪽 여백 (px) */
  inset?: { left: number; top: number; right: number; bottom: number };
  /** 자동 맞춤: 없음(기본) / 넘치면 글자 줄이기 / 상자를 글에 맞추기 */
  autofit?: "none" | "shrink" | "resize";
  /** 텍스트 방향 (가로·세로·90°·270°) */
  direction?: TextDirection;
  /** 다단 (1~3) */
  columns?: number;
  /** 단 간격 (px) */
  columnGap?: number;
}

/** 번호 형식 (Paragraph.marker, 번호 목록일 때) */
export type NumberFormat = "decimal" | "lowerAlpha" | "upperAlpha" | "lowerRoman" | "upperRoman" | "hangul" | "hangulConsonant";
export const MAX_LIST_LEVEL = 8;

export type TextAlign = "left" | "center" | "right" | "justify";

export interface Paragraph {
  runs: Run[];
  align: TextAlign;
  list?: "bullet" | "ordered";
  /** 줄 간격 (글자 크기의 배수) */
  lineHeight?: number;
  /** 목록 수준 0~8 */
  level?: number;
  /** 글머리 기호(글자 하나) 또는 번호 형식(NumberFormat) */
  marker?: string;
  /** 번호 목록 시작 번호 */
  start?: number;
  /** 텍스트 앞 들여쓰기 (px) */
  indent?: number;
  /** 첫 줄 들여쓰기 (px, 음수면 내어쓰기) */
  firstLine?: number;
  /** 단락 앞/뒤 간격 (px) */
  spaceBefore?: number;
  spaceAfter?: number;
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
  /** 글꼴 굵기 100~900 (있으면 bold 보다 우선) */
  weight?: number;
  /** 자간 (em) */
  letterSpacing?: number;
  /** 취소선 */
  strike?: boolean;
  /** 위/아래 첨자 */
  script?: "super" | "sub";
  /** 텍스트 강조 색 */
  highlight?: Color;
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
  | { type: "setTheme"; theme: Theme }
  /** resize: keep(그대로) | scale(맞춤 확인) | clamp(최대화) */
  | { type: "setSlideSize"; size: { width: number; height: number }; resize: "keep" | "scale" | "clamp" }
  | { type: "setSlideHidden"; slideId: Id; hidden: boolean }
  | { type: "setShowSettings"; show: ShowSettings }
  | { type: "setSlideGroups"; slideId: Id; groups: Id[][] }
  | { type: "setSlideAmbient"; slideId: Id; ambient?: AmbientEffect | null }
  | { type: "setContent"; elementId: Id; content: Content }
  | { type: "convertContent"; elementId: Id; content: Content }
  | { type: "setFonts"; fonts: DocFont[] }
  | { type: "setInteractions"; elementId: Id; interactions: Interaction[]; startHidden: boolean }
  | { type: "setAnchor"; elementId: Id; anchor: Anchor | null }
  | { type: "initMaster" }
  | { type: "insertLayout"; index?: number; layout: Slide }
  | { type: "deleteLayout"; layoutId: Id }
  | { type: "renameLayout"; layoutId: Id; name: string }
  | { type: "setSlideLayout"; slideId: Id; layout?: Id | null; hideMaster: boolean }
  | { type: "applyLayout"; slideId: Id; layoutId: Id }
  | { type: "setLockAspect"; elementId: Id; lock: boolean }
  | { type: "setLocked"; elementId: Id; locked: boolean }
  | { type: "setWebProps"; elementId: Id; web: WebProps }
  | { type: "setStylesheet"; stylesheet: string }
  | { type: "setScript"; script: string }
  | { type: "setDocMeta"; title?: string; lang?: string }
  | { type: "setSections"; sections: Section[] }
  | { type: "setComponent"; elementId: Id; component: ComponentRef | null }
  | { type: "insertInstance"; slideId: Id; mainId: Id; x: number; y: number }
  | { type: "detachInstance"; elementId: Id }
  | { type: "resetOverrides"; elementId: Id }
  | { type: "setTokens"; tokens: DesignToken[]; renames?: [string, string][] }
  | { type: "restoreElements"; elements: Element[] }
  | { type: "setBreakpoints"; breakpoints: Breakpoint[] }
  | { type: "setResponsive"; elementId: Id; responsive: ResponsiveStyle[] }
  | { type: "setResponsiveFrames"; breakpoint: BreakpointKind; frames: [Id, Frame][] }
  | { type: "setElementName"; elementId: Id; name?: string | null }
  | { type: "setElementHidden"; elementId: Id; hidden: boolean }
  | { type: "setMetaProperties"; props: MetaProperties }
  | { type: "restoreSlide"; slide: Slide }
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
  transition: { kind: "none", durationMs: 500, easing: "ease-out", direction: "from-right", sound: "none", advanceOnClick: true },
  notes: "",
  elements: [],
});

/** 문서 객체 깊은 복사 (커맨드 페이로드를 만들 때 원본을 건드리지 않도록) */
export const clone = <T,>(v: T): T => structuredClone(v);
