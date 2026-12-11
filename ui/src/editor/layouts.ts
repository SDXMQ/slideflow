import { editor } from "./store.ts";
import { clone, defaultStyle, emptySlide, type Element, type Frame, type PlaceholderKind, type Presentation, type Slide } from "../model.ts";

/**
 * 새 슬라이드 레이아웃 프리셋 (홈·삽입 탭 공용). 진짜 마스터가 아니라
 * 자리 표시 텍스트 상자 묶음이다. 좌표는 1920x1080 기준이며 다른 크기면 비례 변환한다.
 */
export interface LayoutPreset {
  id: string;
  name: string;
  /** 갤러리 미리보기용 상자 (0~1 비율 좌표) */
  boxes: { x: number; y: number; w: number; h: number; kind: "title" | "body" | "subtitle" }[];
}

const T = { x: 0.06, y: 0.07, w: 0.88, h: 0.15 };

export const LAYOUTS: LayoutPreset[] = [
  {
    id: "title",
    name: "제목 슬라이드",
    boxes: [
      { x: 0.1, y: 0.3, w: 0.8, h: 0.22, kind: "title" },
      { x: 0.2, y: 0.56, w: 0.6, h: 0.12, kind: "subtitle" },
    ],
  },
  { id: "title-content", name: "제목 및 내용", boxes: [{ ...T, kind: "title" }, { x: 0.06, y: 0.26, w: 0.88, h: 0.66, kind: "body" }] },
  {
    id: "section",
    name: "구역 머리글",
    boxes: [
      { x: 0.08, y: 0.38, w: 0.84, h: 0.2, kind: "title" },
      { x: 0.08, y: 0.6, w: 0.84, h: 0.1, kind: "subtitle" },
    ],
  },
  {
    id: "two-content",
    name: "콘텐츠 2개",
    boxes: [
      { ...T, kind: "title" },
      { x: 0.06, y: 0.26, w: 0.43, h: 0.66, kind: "body" },
      { x: 0.51, y: 0.26, w: 0.43, h: 0.66, kind: "body" },
    ],
  },
  { id: "title-only", name: "제목만", boxes: [{ ...T, kind: "title" }] },
  { id: "blank", name: "빈 화면", boxes: [] },
];

const PLACEHOLDER = { title: "제목을 입력하세요", subtitle: "부제목을 입력하세요", body: "텍스트를 입력하세요" };
const SIZE = { title: 72, subtitle: 40, body: 36 };

/** 프리셋으로 새 슬라이드(요소 id 비움) 생성 */
export function buildLayout(id: string, stage = { width: 1920, height: 1080 }): Slide {
  const preset = LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[1];
  const slide = emptySlide();
  slide.elements = preset.boxes.map((b): Element => {
    const frame: Frame = { x: b.x * stage.width, y: b.y * stage.height, w: b.w * stage.width, h: b.h * stage.height, rotation: 0 };
    const centered = b.kind !== "body" && preset.id !== "section";
    return {
      id: "",
      frame,
      style: defaultStyle(),
      effects: [],
      animations: [],
      content: {
        type: "text",
        verticalAlign: b.kind === "body" ? "top" : "middle",
        paragraphs: [
          {
            align: centered ? "center" : "left",
            list: b.kind === "body" ? "bullet" : undefined,
            runs: [{ text: PLACEHOLDER[b.kind], size: SIZE[b.kind], bold: b.kind === "title" || undefined }],
          },
        ],
      },
    };
  });
  return slide;
}

/** 문서의 레이아웃 목록 (마스터 제외). 마스터가 없는 문서면 기본 프리셋 */
export function layoutChoices(doc: Presentation | null | undefined): LayoutPreset[] {
  const list = doc?.layouts?.slice(1) ?? [];
  if (!doc || list.length === 0) return LAYOUTS;
  const { width, height } = doc.meta.size;
  return list.map((l) => ({
    id: l.id,
    name: l.name ?? "레이아웃",
    boxes: l.elements.flatMap((e) =>
      e.placeholder
        ? [
            {
              x: e.frame.x / width,
              y: e.frame.y / height,
              w: e.frame.w / width,
              h: e.frame.h / height,
              kind: e.placeholder.kind === "picture" ? ("body" as const) : e.placeholder.kind,
            },
          ]
        : [],
    ),
  }));
}

/** 레이아웃을 따르는 새 슬라이드 (id 비움). id 가 없으면 "제목 및 내용" */
export function slideFor(doc: Presentation | null | undefined, id?: string): Slide {
  const list = doc?.layouts?.slice(1) ?? [];
  const l = id === undefined ? (list.find((x) => x.name === "제목 및 내용") ?? list[0]) : list.find((x) => x.id === id);
  if (!l) return buildLayout(id ?? "title-content", doc?.meta.size);
  const slide = emptySlide();
  slide.layout = l.id;
  slide.elements = l.elements.filter((e) => e.placeholder).map((e) => ({ ...clone(e), id: "" }));
  return slide;
}

const PH_NAME: Record<PlaceholderKind, string> = { title: "제목", subtitle: "부제목", body: "텍스트", picture: "그림" };
export const placeholderName = (k: PlaceholderKind) => PH_NAME[k];

/** 레이아웃에 넣을 개체 틀 (가운데, 같은 종류의 다음 번호) */
export function placeholderElement(kind: PlaceholderKind, layout: Slide, stage = { width: 1920, height: 1080 }): Element {
  const index = Math.max(-1, ...layout.elements.filter((e) => e.placeholder?.kind === kind).map((e) => e.placeholder!.index)) + 1;
  const w = stage.width * (kind === "title" ? 0.88 : 0.5);
  const h = stage.height * (kind === "body" || kind === "picture" ? 0.45 : 0.15);
  const frame: Frame = { x: (stage.width - w) / 2, y: (stage.height - h) / 2, w, h, rotation: 0 };
  const size = kind === "title" ? 72 : kind === "subtitle" ? 40 : 36;
  return {
    id: "",
    frame,
    style: kind === "picture" ? { ...defaultStyle(), border: { color: "#9aa0a6", width: 2, style: "dashed" } } : defaultStyle(),
    effects: [],
    animations: [],
    placeholder: { kind, index },
    content: {
      type: "text",
      verticalAlign: kind === "body" ? "top" : "middle",
      paragraphs: [
        {
          align: kind === "body" ? "left" : "center",
          list: kind === "body" ? "bullet" : undefined,
          runs: [{ text: kind === "picture" ? "그림" : PLACEHOLDER[kind], size, bold: kind === "title" || undefined }],
        },
      ],
    },
  };
}

/** 현재 슬라이드의 텍스트 상자들을 레이아웃 자리로 옮기고, 모자라면 자리 표시 상자를 더한다 */
export async function applyLayout(id: string) {
  const s = editor();
  const doc = s.doc;
  const slide = doc?.slides.find((x) => x.id === s.currentSlideId);
  if (!doc || !slide) return;
  if (doc.layouts?.some((l) => l.id === id)) {
    await s.apply({ type: "applyLayout", slideId: slide.id, layoutId: id });
    return;
  }
  const target = buildLayout(id, doc.meta.size);
  const texts = slide.elements.filter((e) => e.content.type === "text");
  const frames: [string, Element["frame"]][] = [];
  const inserts = target.elements.slice(texts.length).map((element) => ({ type: "insertElement", slideId: slide.id, element }));
  target.elements.forEach((t, i) => texts[i] && frames.push([texts[i].id, t.frame]));
  const cmds = [...(frames.length ? [{ type: "setFrames", frames }] : []), ...inserts];
  if (cmds.length) await s.apply({ type: "batch", commands: cmds });
}
