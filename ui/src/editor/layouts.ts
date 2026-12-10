import { defaultStyle, emptySlide, type Element, type Frame, type Slide } from "../model.ts";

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
