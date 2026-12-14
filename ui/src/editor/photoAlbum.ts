import { defaultStyle, emptySlide, type Element, type Frame, type Id, type Slide, type Style, type TextAlign } from "../model.ts";

export type AlbumLayout = "fit" | "one" | "two" | "four" | "oneWithTitle" | "twoWithTitle";
export type AlbumFrameStyle = "rect" | "rounded" | "shadow" | "border";

export interface AlbumPhoto {
  assetId: Id;
  width: number;
  height: number;
  caption: string;
}

export interface AlbumOptions {
  title: string;
  subtitle?: string;
  layout: AlbumLayout;
  frameStyle: AlbumFrameStyle;
  showCaptions: boolean;
  includeTitleSlide: boolean;
  slideWidth: number;
  slideHeight: number;
}

export const ALBUM_LAYOUT_LABELS: { value: AlbumLayout; label: string }[] = [
  { value: "fit", label: "슬라이드에 맞추기 (1장)" },
  { value: "one", label: "사진 1장" },
  { value: "two", label: "사진 2장" },
  { value: "four", label: "사진 4장" },
  { value: "oneWithTitle", label: "제목 및 사진 1장" },
  { value: "twoWithTitle", label: "제목 및 사진 2장" },
];

export const ALBUM_FRAME_LABELS: { value: AlbumFrameStyle; label: string }[] = [
  { value: "rect", label: "직사각형" },
  { value: "rounded", label: "둥근 모서리" },
  { value: "shadow", label: "그림자 프레임" },
  { value: "border", label: "흰색 테두리" },
];

const MARGIN = 96;
const GAP = 40;
const CAPTION_H = 48;
const CAPTION_GAP = 8;

function containFrame(natW: number, natH: number, slot: { x: number; y: number; w: number; h: number }): Frame {
  const sw = Math.max(1, natW || 1600);
  const sh = Math.max(1, natH || 900);
  const scale = Math.min(slot.w / sw, slot.h / sh);
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  return {
    x: Math.round(slot.x + (slot.w - w) / 2),
    y: Math.round(slot.y + (slot.h - h) / 2),
    w,
    h,
    rotation: 0,
  };
}

function makeTextElement(
  text: string,
  frame: Frame,
  opts: { size: number; bold?: boolean; align?: TextAlign; color?: string },
): Element {
  return {
    id: "",
    frame,
    style: defaultStyle(),
    effects: [],
    animations: [],
    content: {
      type: "text",
      verticalAlign: "middle",
      paragraphs: [
        {
          align: opts.align ?? "left",
          runs: [
            {
              text,
              size: opts.size,
              bold: opts.bold ?? false,
              color: opts.color ?? "#111827",
            },
          ],
        },
      ],
    },
  };
}

function makePhotoStyle(frameStyle: AlbumFrameStyle): Style {
  const style = defaultStyle();
  if (frameStyle === "rounded") {
    style.radius = 24;
  } else if (frameStyle === "shadow") {
    style.shadow = { x: 0, y: 8, blur: 24, spread: 0, color: "rgba(15, 23, 42, 0.24)" };
  } else if (frameStyle === "border") {
    style.border = { width: 8, color: "#ffffff", style: "solid" };
    style.shadow = { x: 0, y: 8, blur: 24, spread: 0, color: "rgba(15, 23, 42, 0.22)" };
  }
  return style;
}

function photosPerSlide(layout: AlbumLayout): number {
  if (layout === "four") return 4;
  if (layout === "two" || layout === "twoWithTitle") return 2;
  return 1;
}

/** 사진 목록과 레이아웃 설정으로 삽입할 새 슬라이드 배열 생성 (ID는 ""로 두어 코어가 발급) */
export function buildPhotoAlbumSlides(photos: AlbumPhoto[], opts: AlbumOptions): Slide[] {
  if (photos.length === 0) return [];
  const W = Math.max(320, opts.slideWidth);
  const H = Math.max(240, opts.slideHeight);
  const slides: Slide[] = [];

  if (opts.includeTitleSlide && opts.title.trim()) {
    const cover = emptySlide();
    const hasSub = Boolean(opts.subtitle?.trim());
    cover.elements.push(
      makeTextElement(
        opts.title.trim(),
        { x: MARGIN, y: Math.round(H * (hasSub ? 0.34 : 0.42)), w: W - MARGIN * 2, h: 120, rotation: 0 },
        { size: 64, bold: true, align: "center" },
      ),
    );
    if (hasSub) {
      cover.elements.push(
        makeTextElement(
          opts.subtitle!.trim(),
          { x: MARGIN, y: Math.round(H * 0.52), w: W - MARGIN * 2, h: 72, rotation: 0 },
          { size: 28, align: "center", color: "#475569" },
        ),
      );
    }
    slides.push(cover);
  }

  const perSlide = photosPerSlide(opts.layout);
  const margin = opts.layout === "fit" ? 0 : MARGIN;
  const gap = opts.layout === "fit" ? 0 : GAP;
  const withTitle = opts.layout === "oneWithTitle" || opts.layout === "twoWithTitle";
  const withCaption = opts.showCaptions && opts.layout !== "fit";
  const topY = withTitle ? 164 : margin;
  const areaW = Math.max(100, W - margin * 2);
  const areaH = Math.max(100, H - topY - margin);
  const cols = perSlide >= 2 ? 2 : 1;
  const rows = perSlide === 4 ? 2 : 1;
  const cellW = (areaW - gap * (cols - 1)) / cols;
  const cellH = (areaH - gap * (rows - 1)) / rows;

  for (let start = 0; start < photos.length; start += perSlide) {
    const chunk = photos.slice(start, start + perSlide);
    const slide = emptySlide();
    if (withTitle) {
      slide.elements.push(
        makeTextElement(
          opts.title.trim() || "사진 앨범",
          { x: margin, y: 48, w: areaW, h: 92, rotation: 0 },
          { size: 40, bold: true, align: "left" },
        ),
      );
    }

    chunk.forEach((photo, k) => {
      const col = k % cols;
      const row = Math.floor(k / cols);
      const cellX = margin + col * (cellW + gap);
      const cellY = topY + row * (cellH + gap);
      const imgH = withCaption ? Math.max(40, cellH - CAPTION_H - CAPTION_GAP) : cellH;
      const frame = containFrame(photo.width, photo.height, { x: cellX, y: cellY, w: cellW, h: imgH });
      slide.elements.push({
        id: "",
        frame,
        style: makePhotoStyle(opts.frameStyle),
        effects: [],
        animations: [],
        content: {
          type: "image",
          assetId: photo.assetId,
          alt: photo.caption.trim() || "사진",
        },
      });
      if (withCaption) {
        slide.elements.push(
          makeTextElement(
            photo.caption.trim() || "사진",
            {
              x: Math.round(cellX),
              y: Math.round(cellY + imgH + CAPTION_GAP),
              w: Math.round(cellW),
              h: CAPTION_H,
              rotation: 0,
            },
            { size: 20, align: "center", color: "#334155" },
          ),
        );
      }
    });

    slides.push(slide);
  }

  return slides;
}
