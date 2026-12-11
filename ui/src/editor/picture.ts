import { create } from "zustand";
import type { Command, Element, Frame, Id, ImageCrop, ShapeKind } from "../model.ts";
import { batch } from "./actions.ts";
import { findElement } from "./objects.ts";
import { editor } from "./store.ts";

/**
 * 그림 서식: 자르기·도형에 맞춰 자르기·가로 세로 비율·채우기/맞춤.
 * 자르기 값은 원본 그림 너비·높이에 대한 비율이다 (코어 ImageCrop 과 같음).
 */

type ImageEl = Element & { content: Extract<Element["content"], { type: "image" }> };

export const NO_CROP: ImageCrop = { left: 0, top: 0, right: 0, bottom: 0 };

export const isImage = (el: Element | undefined | null): el is ImageEl => el?.content.type === "image";

const finite = (v: number) => (Number.isFinite(v) ? v : 0);

/** 코어와 같은 규칙으로 정리한 자르기 값. 자르지 않았으면 null */
export function visibleCrop(c: ImageCrop | undefined): ImageCrop | null {
  if (!c) return null;
  const f = (v: number) => Math.max(-4, Math.min(0.98, finite(v)));
  const out = { left: f(c.left), top: f(c.top), right: f(c.right), bottom: f(c.bottom) };
  if (!out.left && !out.top && !out.right && !out.bottom) return null;
  if (1 - out.left - out.right < 0.02 || 1 - out.top - out.bottom < 0.02) return null;
  return out;
}

/** 그림 원본 크기 (에셋에 적힌 값, 없으면 화면에 그려진 img, 그래도 없으면 frame 비율) */
export function naturalSize(el: ImageEl): { w: number; h: number } {
  const a = editor().doc?.assets.find((x) => x.id === el.content.assetId);
  if (a?.width && a?.height) return { w: a.width, h: a.height };
  const img = document.querySelector<HTMLImageElement>(`.slide-render [data-el-id="${CSS.escape(el.id)}"] img`);
  if (img?.naturalWidth && img.naturalHeight) return { w: img.naturalWidth, h: img.naturalHeight };
  return { w: el.frame.w || 1, h: el.frame.h || 1 };
}

/** 그림 src (캔버스에 그려진 img 에서) */
export function imageSrc(id: Id): string | null {
  return document.querySelector<HTMLImageElement>(`.slide-render [data-el-id="${CSS.escape(id)}"] img`)?.src ?? null;
}

/**
 * 원본 비율 imgAR 인 그림이 비율 frameAR 칸을 덮도록(cover) 또는 다 보이도록(contain) 자른 값.
 * center 는 원본에서 가운데로 둘 점 (0..1).
 */
export function fitCrop(imgAR: number, frameAR: number, mode: "cover" | "contain", center = { x: 0.5, y: 0.5 }): ImageCrop {
  if (!(imgAR > 0) || !(frameAR > 0)) return { ...NO_CROP };
  // 보이는 너비·높이 비율 (원본 대비)
  let vw = 1;
  let vh = 1;
  const wider = imgAR > frameAR;
  if (mode === "cover") {
    if (wider) vw = frameAR / imgAR;
    else vh = imgAR / frameAR;
  } else {
    if (wider) vh = imgAR / frameAR;
    else vw = frameAR / imgAR;
  }
  const place = (v: number, c: number): [number, number] => {
    if (v >= 1) {
      const pad = (v - 1) / 2;
      return [-pad, -pad];
    }
    const start = Math.max(0, Math.min(1 - v, c - v / 2));
    return [start, 1 - v - start];
  };
  const [left, right] = place(vw, center.x);
  const [top, bottom] = place(vh, center.y);
  return round({ left, top, right, bottom });
}

const round = (c: ImageCrop): ImageCrop => {
  const r = (v: number) => Math.round(v * 10000) / 10000 || 0;
  return { left: r(c.left), top: r(c.top), right: r(c.right), bottom: r(c.bottom) };
};

/** 지금 보이는 자르기 (자르지 않았으면 cover 로 보이는 모양) */
export function effectiveCrop(el: ImageEl, frame: Frame = el.frame): ImageCrop {
  const v = visibleCrop(el.content.crop);
  if (v) return v;
  const n = naturalSize(el);
  return fitCrop(n.w / n.h, frame.w / Math.max(frame.h, 1e-6), "cover");
}

/** 보이는 부분의 가운데 (원본 비율 좌표) */
function cropCenter(c: ImageCrop) {
  return { x: (c.left + 1 - c.right) / 2, y: (c.top + 1 - c.bottom) / 2 };
}

function contentCmd(el: ImageEl, patch: Partial<ImageEl["content"]>): Command {
  const content = { ...el.content, ...patch };
  if (!content.crop || !visibleCrop(content.crop)) delete content.crop;
  if (!content.mask) delete content.mask;
  return { type: "setContent", elementId: el.id, content } as Command;
}

/** 선택된 그림 하나 */
export function selectedImage(): ImageEl | null {
  const s = editor();
  if (s.selection.length !== 1) return null;
  const el = findElement(s.selection[0]);
  return isImage(el) ? el : null;
}

/** 채우기: 칸을 다 덮도록 / 맞춤: 그림이 다 보이도록 (지금 가운데를 지킴) */
export async function fitPicture(mode: "cover" | "contain", el = selectedImage()) {
  if (!el) return;
  const n = naturalSize(el);
  const crop = fitCrop(n.w / n.h, el.frame.w / Math.max(el.frame.h, 1e-6), mode, cropCenter(effectiveCrop(el)));
  await editor().apply(contentCmd(el, { crop }));
}

/** 가로 세로 비율에 맞춰 자르기: 지금 상자 안에 들어가는 가장 큰 크기로 줄이고 그림은 덮게 자른다 */
export async function cropToAspect(ratio: number, el = selectedImage()) {
  if (!el || !(ratio > 0)) return;
  const f = el.frame;
  let w = f.w;
  let h = w / ratio;
  if (h > f.h) {
    h = f.h;
    w = h * ratio;
  }
  const frame = { ...f, x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100 };
  const n = naturalSize(el);
  const crop = fitCrop(n.w / n.h, ratio, "cover", cropCenter(effectiveCrop(el)));
  await editor().apply(batch([{ type: "setFrames", frames: [[el.id, frame]] } as Command, contentCmd(el, { crop })]));
}

/** 도형에 맞춰 자르기 (null 이면 도형 모양 없앰) */
export async function setPictureMask(mask: ShapeKind | null, el = selectedImage()) {
  if (!el) return;
  await editor().apply(contentCmd(el, { mask: mask && mask !== "rect" ? mask : undefined }));
}

/** 자르기·도형 모양을 없애고 원본 비율로 되돌린다 (너비는 그대로) */
export async function resetPicture(el = selectedImage()) {
  if (!el) return;
  const n = naturalSize(el);
  const h = Math.round((el.frame.w * n.h) / n.w);
  const frame = { ...el.frame, y: el.frame.y + (el.frame.h - h) / 2, h };
  await editor().apply(batch([{ type: "setFrames", frames: [[el.id, frame]] } as Command, contentCmd(el, { crop: undefined, mask: undefined })]));
}

// ---------- 자르기 모드 (캔버스) ----------

interface CropState {
  elementId: Id | null;
  /** 끌고 있는 동안의 frame·자르기 (커밋 전) */
  frame: Frame | null;
  crop: ImageCrop | null;
  start: (id?: Id) => void;
  set: (frame: Frame, crop: ImageCrop) => void;
  /** 바꾼 값을 커밋하고 끝낸다 */
  finish: () => Promise<void>;
  cancel: () => void;
}

export const useCrop = create<CropState>()((set, get) => ({
  elementId: null,
  frame: null,
  crop: null,
  start: (id) => {
    const el = id ? findElement(id) : selectedImage();
    if (!isImage(el)) return;
    editor().setSelection([el.id]);
    set({ elementId: el.id, frame: el.frame, crop: effectiveCrop(el) });
  },
  set: (frame, crop) => set({ frame, crop }),
  finish: async () => {
    const { elementId, frame, crop } = get();
    set({ elementId: null, frame: null, crop: null });
    const el = elementId ? findElement(elementId) : undefined;
    if (!isImage(el) || !frame || !crop) return;
    const next = round(crop);
    const sameFrame = (["x", "y", "w", "h"] as const).every((k) => Math.abs(frame[k] - el.frame[k]) < 0.01);
    const before = effectiveCrop(el);
    const sameCrop = (["left", "top", "right", "bottom"] as const).every((k) => Math.abs(next[k] - before[k]) < 1e-4);
    if (sameFrame && sameCrop) return;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const f = { ...frame, x: r2(frame.x), y: r2(frame.y), w: Math.max(1, r2(frame.w)), h: Math.max(1, r2(frame.h)) };
    await editor().apply(batch([{ type: "setFrames", frames: [[el.id, f]] } as Command, contentCmd(el, { crop: next })]));
  },
  cancel: () => set({ elementId: null, frame: null, crop: null }),
}));
