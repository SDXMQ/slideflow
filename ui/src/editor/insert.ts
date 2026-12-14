import type { CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { hasBackend } from "../ipc.ts";
import { clone, type Asset, type Color, type Effect, type Element, type Footer, type Frame, type Id, type Interaction, type InteractionAction, type MediaOptions, type ShapeKind, type SubPath, type SvgNode } from "../model.ts";
import { LINE_SHAPES } from "../shapes/catalog.ts";
import { fromStage } from "../shapes/pathGeom.ts";
import { insertElement, newElement, textContent, updateSelectedText, batch } from "./actions.ts";
import { classifyDroppedFile } from "./clipboardUtils.ts";
import { normalizeMediaPatch } from "./mediaTimeline.ts";
import { currentSlide, editor, selectedElements } from "./store.ts";

/**
 * 삽입 탭 동작 (그림·미디어·도형·아이콘·텍스트 상자·링크·기호·머리글/바닥글).
 * 문서 변경은 모두 코어 커맨드 1회로 커밋한다.
 */

export const stageSize = () => editor().doc?.meta.size ?? { width: 1920, height: 1080 };

/** 테마 강조색 (도형 기본 채우기) */
export const accentColor = (): Color => editor().doc?.theme.colors[1] ?? "#2563eb";
const textColor = (): Color => editor().doc?.theme.colors[0] ?? "#111827";

/** 스테이지 가운데에 w×h 상자 */
export function centered(w: number, h: number): Frame {
  const { width, height } = stageSize();
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w: Math.round(w), h: Math.round(h), rotation: 0 };
}

/** 중심 좌표 근처(없으면 가운데)에 w×h 상자를 스테이지 안쪽으로 맞춰 배치한다 */
export function placeAround(w: number, h: number, center?: { x: number; y: number }): Frame {
  if (!center) return centered(w, h);
  const { width, height } = stageSize();
  const rw = Math.round(w);
  const rh = Math.round(h);
  const x = Math.round(Math.max(0, Math.min(Math.max(0, width - rw), center.x - rw / 2)));
  const y = Math.round(Math.max(0, Math.min(Math.max(0, height - rh), center.y - rh / 2)));
  return { x, y, w: rw, h: rh, rotation: 0 };
}

/** 최대 maxW×maxH 안에 비율을 유지해 맞춘 크기 */
export function fitSize(w: number, h: number, maxW: number, maxH: number) {
  if (!(w > 0 && h > 0)) return { w: maxW, h: maxH };
  const s = Math.min(1, maxW / w, maxH / h);
  return { w: w * s, h: h * s };
}

// ---------- 파일 선택 / 에셋 ----------

/** 숨은 <input type="file"> 로 로컬 파일 하나 고르기 (취소하면 null) */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    let done = false;
    const finish = (f: File | null) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(f);
    };
    input.addEventListener("change", () => finish(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

/** 파일 바이트를 코어 문서 에셋으로 등록 (IPC add_asset) */
export async function addAsset(file: File, kind: "image" | "video" | "audio" | "model", size?: { w: number; h: number }): Promise<Asset> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const headers: Record<string, string> = { "x-sf-kind": kind, "x-sf-mime": file.type || guessMime(file.name, kind) };
  if (size) {
    headers["x-sf-width"] = String(Math.round(size.w));
    headers["x-sf-height"] = String(Math.round(size.h));
  }
  return invoke<Asset>("add_asset", bytes, { headers });
}

function guessMime(name: string, kind: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  };
  return map[ext] ?? `${kind}/${ext || "octet-stream"}`;
}

/** 이미지/비디오 원본 크기 (실패하면 null) */
export function mediaSize(file: File, kind: "image" | "video"): Promise<{ w: number; h: number } | null> {
  const url = URL.createObjectURL(file);
  return new Promise<{ w: number; h: number } | null>((resolve) => {
    if (kind === "image") {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = url;
    } else {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => resolve(v.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : null);
      v.onerror = () => resolve(null);
      v.src = url;
    }
  }).finally(() => URL.revokeObjectURL(url));
}

async function guarded<T>(fn: () => Promise<T>): Promise<T | null> {
  if (!hasBackend) return null;
  try {
    return await fn();
  } catch (e) {
    editor().setError(String(e));
    return null;
  }
}

/** 이미지 File 을 에셋으로 등록하고 슬라이드에 삽입한다 */
export async function insertPictureFile(file: File, center?: { x: number; y: number }): Promise<Id | null> {
  return guarded(async () => {
    const size = await mediaSize(file, "image");
    const asset = await addAsset(file, "image", size ?? undefined);
    const { width, height } = stageSize();
    const fit = fitSize(size?.w ?? 800, size?.h ?? 600, width * 0.6, height * 0.6);
    return insertElement(newElement({ type: "image", assetId: asset.id, alt: "" }, placeAround(fit.w, fit.h, center)));
  });
}

/** 그림: 파일 선택 → 에셋 등록 → 비율 유지한 이미지 요소 */
export async function insertPicture() {
  const file = await pickFile("image/*");
  if (!file) return;
  await insertPictureFile(file);
}

/** 그림 파일을 골라 에셋으로만 등록 (그림 채우기 등). 취소·실패면 null */
export async function pickImageAsset(): Promise<Asset | null> {
  const file = await pickFile("image/*");
  if (!file) return null;
  return guarded(async () => {
    const size = await mediaSize(file, "image");
    return addAsset(file, "image", size ?? undefined);
  });
}

/** 비디오/오디오 File 을 에셋으로 등록하고 슬라이드에 삽입한다 */
export async function insertMediaFile(kind: "video" | "audio", file: File, center?: { x: number; y: number }): Promise<Id | null> {
  return guarded(async () => {
    const size = kind === "video" ? await mediaSize(file, "video") : null;
    const asset = await addAsset(file, kind, size ?? undefined);
    const { width, height } = stageSize();
    const box = kind === "video" ? fitSize(size?.w ?? 1280, size?.h ?? 720, width * 0.6, height * 0.6) : { w: 480, h: 64 };
    const media = { autoplay: false, loop: false };
    return insertElement(newElement({ type: kind, assetId: asset.id, media }, placeAround(box.w, box.h, center)));
  });
}

/** 비디오/오디오: 파일 선택 → 에셋 등록 → 미디어 요소 */
export async function insertMedia(kind: "video" | "audio") {
  const file = await pickFile(kind === "video" ? "video/*" : "audio/*");
  if (!file) return;
  await insertMediaFile(kind, file);
}

/** 드롭된 OS 미디어 파일들을 순서대로 슬라이드에 삽입하고 성공 개수를 돌려준다 */
export async function insertDroppedFiles(files: File[], point?: { x: number; y: number }): Promise<number> {
  let inserted = 0;
  for (const file of files) {
    const kind = classifyDroppedFile(file.name, file.type);
    if (!kind) continue;
    const at = point ? { x: point.x + inserted * 24, y: point.y + inserted * 24 } : undefined;
    const id = kind === "image" ? await insertPictureFile(file, at) : await insertMediaFile(kind, file, at);
    if (id) inserted++;
  }
  return inserted;
}

/** 선택된 비디오/오디오 요소의 재생 옵션 변경 */
export async function setMediaOptions(patch: Partial<MediaOptions>) {
  const cmds = selectedElements()
    .filter((e) => e.content.type === "video" || e.content.type === "audio")
    .map((e) => {
      const content = clone(e.content);
      if (content.type === "video" || content.type === "audio") {
        content.media = normalizeMediaPatch(content.media, patch);
      }
      return { type: "setContent" as const, elementId: e.id, content };
    });
  if (cmds.length) await editor().apply(batch(cmds));
}

// ---------- 도형 / 아이콘 ----------

const SHAPE_SIZE: Record<string, { w: number; h: number }> = {
  line: { w: 400, h: 20 },
  arrowRight: { w: 360, h: 200 },
  arrowLeft: { w: 360, h: 200 },
  arrowUp: { w: 200, h: 360 },
  arrowDown: { w: 200, h: 360 },
  upDownArrow: { w: 180, h: 360 },
  leftRightArrow: { w: 360, h: 180 },
  stripedRightArrow: { w: 360, h: 200 },
  notchedRightArrow: { w: 360, h: 200 },
  homePlate: { w: 360, h: 200 },
  chevron: { w: 300, h: 200 },
  curvedRightArrow: { w: 160, h: 320 },
  curvedLeftArrow: { w: 160, h: 320 },
  curvedUpArrow: { w: 320, h: 160 },
  curvedDownArrow: { w: 320, h: 160 },
  parallelogram: { w: 360, h: 200 },
  trapezoid: { w: 360, h: 220 },
  rect: { w: 360, h: 220 },
  roundRect: { w: 360, h: 220 },
  leftBracket: { w: 60, h: 300 },
  rightBracket: { w: 60, h: 300 },
  leftBrace: { w: 80, h: 300 },
  rightBrace: { w: 80, h: 300 },
  bracketPair: { w: 360, h: 220 },
  bracePair: { w: 360, h: 220 },
  wave: { w: 360, h: 220 },
  doubleWave: { w: 360, h: 220 },
  ribbonDown: { w: 400, h: 200 },
  ribbonUp: { w: 400, h: 200 },
  ellipseRibbonDown: { w: 400, h: 200 },
  ellipseRibbonUp: { w: 400, h: 200 },
  horizontalScroll: { w: 400, h: 260 },
  verticalScroll: { w: 260, h: 400 },
};

/** 실행 단추를 넣으면 붙는 동작 (처음·끝은 넣을 때의 첫·마지막 슬라이드) */
function actionInteraction(kind: ShapeKind): Interaction[] {
  const slides = editor().doc?.slides ?? [];
  const go = (i: number): InteractionAction | null => (slides[i] ? { type: "goToSlide", slideId: slides[i].id } : null);
  const action: InteractionAction | null =
    kind === "actionBack" || kind === "actionReturn"
      ? { type: "prevSlide" }
      : kind === "actionForward"
        ? { type: "nextSlide" }
        : kind === "actionBeginning" || kind === "actionHome"
          ? go(0)
          : kind === "actionEnd"
            ? go(slides.length - 1)
            : null;
  return action ? [{ trigger: "click", action }] : [];
}

export function shapeElement(kind: ShapeKind, frame?: Frame): Omit<Element, "id"> {
  const sz = SHAPE_SIZE[kind] ?? (kind.startsWith("action") ? { w: 160, h: 160 } : LINE_SHAPES.has(kind) ? { w: 360, h: 220 } : { w: 280, h: 280 });
  const el = newElement({ type: "shape", shape: kind }, frame ?? centered(sz.w, sz.h));
  if (LINE_SHAPES.has(kind)) el.style.border = { width: 4, color: textColor(), style: "solid" };
  else el.style.fill = { type: "solid", color: accentColor() };
  const ints = actionInteraction(kind);
  if (ints.length) el.interactions = ints;
  return el;
}

export const insertShape = (kind: ShapeKind) => guarded(() => insertElement(shapeElement(kind)));

/** 도형 기본 크기 (클릭만 했을 때) */
export const shapeDefaultSize = (kind: ShapeKind) => SHAPE_SIZE[kind] ?? { w: 280, h: 280 };

/** 도형 그리기 도구 값 (editor().tool). 캔버스에서 끌어서 그린다: canvas/layers/shapeDraw.tsx */
export const shapeTool = (kind: ShapeKind) => `shape:${kind}`;
export const shapeOfTool = (tool: string): ShapeKind | null => (tool.startsWith("shape:") ? (tool.slice(6) as ShapeKind) : null);

/** 그 자리에 도형 삽입 (그리기 도구가 끝날 때) */
export const insertShapeAt = (kind: ShapeKind, frame: Frame) => guarded(() => insertElement(shapeElement(kind, frame)));

/** 자유형 그리기 도구 (editor().tool = "path:<종류>"). 캔버스에서 그린다: canvas/layers/pathDraw.tsx */
export type PathTool = "freeform" | "curve" | "scribble";
export const pathTool = (kind: PathTool) => `path:${kind}`;
export const pathOfTool = (tool: string): PathTool | null =>
  tool === "path:freeform" || tool === "path:curve" || tool === "path:scribble" ? (tool.slice(5) as PathTool) : null;

/** 그린 경로(스테이지 px)로 경로 도형 삽입. 닫힌 경로는 채우기, 열린 경로는 선 */
export function pathElement(subpaths: SubPath[], evenodd = false): Omit<Element, "id"> {
  const { frame, content } = fromStage(subpaths, evenodd);
  const el = newElement({ type: "path", ...content }, frame);
  if (subpaths.some((s) => s.closed)) el.style.fill = { type: "solid", color: accentColor() };
  else el.style.border = { width: 4, color: textColor(), style: "solid" };
  return el;
}

export const insertPathAt = (subpaths: SubPath[]) => guarded(() => insertElement(pathElement(subpaths)));

export async function insertIcon(name: string, nodes: SvgNode[]) {
  await guarded(() =>
    insertElement(newElement({ type: "icon", name, nodes, color: accentColor(), strokeWidth: 2 }, centered(200, 200))),
  );
}

// ---------- 텍스트 ----------

export function textBoxElement(frame?: Frame, text = "텍스트를 입력하세요"): Omit<Element, "id"> {
  return newElement({ type: "text", ...textContent(text, { size: 40 }) }, frame ?? centered(600, 120));
}

/** 텍스트 상자 삽입 후 바로 편집 */
export async function insertTextBox(frame?: Frame) {
  const id = await guarded(() => insertElement(textBoxElement(frame)));
  if (id) editor().setEditingText(id);
}

export interface WordArtPreset {
  id: string;
  name: string;
  /** 갤러리 미리보기 CSS */
  preview: CSSProperties;
  color?: Color;
  effects: Effect[];
}

export const WORDART: WordArtPreset[] = [
  { id: "fill", name: "채우기", preview: { color: "#2563eb" }, color: "#2563eb", effects: [] },
  {
    id: "outline",
    name: "윤곽선",
    preview: { color: "#fff", WebkitTextStroke: "1px #111827" },
    color: "#ffffff",
    effects: [{ type: "textOutline", color: "#111827", width: 3 }],
  },
  {
    id: "shadow",
    name: "그림자",
    preview: { color: "#111827", textShadow: "2px 2px 3px rgb(0 0 0 / 0.4)" },
    color: "#111827",
    effects: [{ type: "textShadow", x: 6, y: 6, blur: 10, color: "rgb(0 0 0 / 0.35)" }],
  },
  {
    id: "gradient",
    name: "그라디언트",
    preview: { backgroundImage: "linear-gradient(90deg,#7f5af0,#2cb67d)", WebkitBackgroundClip: "text", color: "transparent" },
    effects: [{ type: "gradientText", angle: 90, stops: [{ color: "#7f5af0", offset: 0 }, { color: "#2cb67d", offset: 1 }] }],
  },
  {
    id: "sunset",
    name: "노을",
    preview: { backgroundImage: "linear-gradient(90deg,#f97316,#db2777)", WebkitBackgroundClip: "text", color: "transparent" },
    effects: [{ type: "gradientText", angle: 90, stops: [{ color: "#f97316", offset: 0 }, { color: "#db2777", offset: 1 }] }],
  },
  {
    id: "neon",
    name: "네온",
    preview: { color: "#fff", textShadow: "0 0 4px #3cf, 0 0 8px #3cf", background: "#0f172a" },
    effects: [{ type: "neon", color: "#33ccff", size: 16 }],
  },
  {
    id: "neon-pink",
    name: "네온 분홍",
    preview: { color: "#fff", textShadow: "0 0 4px #f0f, 0 0 8px #f0f", background: "#0f172a" },
    effects: [{ type: "neon", color: "#ff33cc", size: 16 }],
  },
  {
    id: "outline-shadow",
    name: "윤곽선 + 그림자",
    preview: { color: "#facc15", WebkitTextStroke: "1px #111827", textShadow: "2px 2px 0 #111827" },
    color: "#facc15",
    effects: [
      { type: "textOutline", color: "#111827", width: 3 },
      { type: "textShadow", x: 6, y: 6, blur: 0, color: "#111827" },
    ],
  },
];

export async function insertWordArt(p: WordArtPreset) {
  const el = newElement(
    {
      type: "text",
      ...textContent("여기에 텍스트 입력", { size: 96, bold: true, color: p.color }, { align: "center" }),
      verticalAlign: "middle",
    },
    centered(1100, 200),
  );
  el.effects = clone(p.effects);
  const id = await guarded(() => insertElement(el));
  if (id) editor().setEditingText(id);
}

/** 기호: 선택된 텍스트 상자 끝에 붙이거나, 없으면 새 텍스트 상자 */
export async function insertSymbol(ch: string) {
  const texts = selectedElements().filter((e) => e.content.type === "text");
  if (texts.length !== 1) {
    await guarded(() => insertElement(textBoxElement(centered(200, 120), ch)));
    return;
  }
  await updateSelectedText((t) => {
    const p = t.paragraphs[t.paragraphs.length - 1];
    if (!p) t.paragraphs.push({ runs: [{ text: ch }], align: "left" });
    else if (p.runs.length === 0) p.runs.push({ text: ch });
    else p.runs[p.runs.length - 1].text += ch;
  });
}

// ---------- 링크 ----------

/** http/https/mailto 만 허용. 도메인만 쓰면 https:// 를 붙인다. 잘못되면 null */
export function normalizeLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(v)) return v;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if ((u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".")) return u.href;
  } catch {
    /* 잘못된 URL */
  }
  return null;
}

/** 선택된 텍스트 요소의 모든 런에 링크 설정 (null = 링크 제거) */
export async function setSelectedLink(url: string | null) {
  await updateSelectedText((t) =>
    t.paragraphs.forEach((p) =>
      p.runs.forEach((r) => {
        if (url) {
          r.link = url;
          r.underline = true;
        } else {
          delete r.link;
          r.underline = undefined;
        }
      }),
    ),
  );
}

// ---------- 머리글/바닥글 ----------

export const emptyFooter = (): Footer => ({
  showDate: false,
  dateText: "",
  autoDate: true,
  showSlideNumber: false,
  showFooter: false,
  footerText: "",
  hideOnFirst: false,
});

/** 현재 슬라이드에 적용되는 머리글/바닥글 (슬라이드 설정 → 문서 기본값) */
export function effectiveFooter(): Footer {
  const s = editor();
  return clone(currentSlide(s)?.footer ?? s.doc?.footer ?? emptyFooter());
}

export const todayText = () => new Date().toLocaleDateString("ko-KR");

/** all: 문서 기본값으로 저장하고 슬라이드별 설정은 지움. 아니면 현재 슬라이드만 */
export async function applyFooter(footer: Footer, all: boolean) {
  const s = editor();
  const doc = s.doc;
  const slide = currentSlide(s);
  if (!doc || !slide) return;
  const f = { ...footer, dateText: footer.autoDate ? todayText() : footer.dateText };
  if (all) {
    await s.apply(
      batch([
        { type: "setDeckFooter", footer: f },
        ...doc.slides.filter((x) => x.footer).map((x) => ({ type: "setSlideFooter", slideId: x.id, footer: null })),
      ]),
    );
  } else {
    await s.apply({ type: "setSlideFooter", slideId: slide.id, footer: f });
  }
}
