import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { hasBackend } from "../ipc.ts";
import type { Id } from "../model.ts";
import { settle } from "./file.ts";
import { renderSlideImages, stageSize } from "./raster.ts";
import { editor } from "./store.ts";

/** 내보내기·인쇄에 넣을 슬라이드: 모두 / 지금 슬라이드 / 번호 직접 (예: "1-3, 5") */
export type SlideRange = { kind: "all" } | { kind: "current" } | { kind: "custom"; text: string };

export interface PickedSlides {
  ids: Id[];
  /** 1부터 센 슬라이드 번호 (파일 이름에 쓴다) */
  numbers: number[];
}

/** "1-3, 5" → [1,2,3,5]. 범위 밖 번호는 버린다. 잘못 쓰면 null */
export function parseSlideNumbers(text: string, count: number): number[] | null {
  const out = new Set<number>();
  for (const raw of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(raw);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b) && n <= count; n++) if (n >= 1) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

/** 범위에 맞는 슬라이드. `includeHidden` 이 아니면 숨긴 슬라이드는 '모두'에서 뺀다 (PowerPoint 와 같게) */
export function pickSlides(range: SlideRange, includeHidden = false): PickedSlides {
  const st = editor();
  const slides = st.doc?.slides ?? [];
  let numbers: number[];
  if (range.kind === "current") {
    const i = slides.findIndex((s) => s.id === st.currentSlideId);
    numbers = [i >= 0 ? i + 1 : 1];
  } else if (range.kind === "custom") {
    numbers = parseSlideNumbers(range.text, slides.length) ?? [];
  } else {
    numbers = slides.flatMap((s, i) => (includeHidden || !s.hidden ? [i + 1] : []));
  }
  numbers = numbers.filter((n) => slides[n - 1]);
  return { ids: numbers.map((n) => slides[n - 1].id), numbers };
}

/** 그림들을 한 본문으로 이어 붙여 코어 명령에 보낸다 (경로는 헤더에 퍼센트 인코딩) */
async function sendImages(cmd: string, blobs: Blob[], meta: Record<string, unknown>): Promise<string> {
  const parts = await Promise.all(blobs.map((b) => b.arrayBuffer()));
  const sizes = parts.map((p) => p.byteLength);
  const body = new Uint8Array(sizes.reduce((a, b) => a + b, 0));
  let at = 0;
  for (const p of parts) {
    body.set(new Uint8Array(p), at);
    at += p.byteLength;
  }
  return invoke<string>(cmd, body, { headers: { "x-sf-meta": encodeURIComponent(JSON.stringify({ ...meta, sizes })) } });
}

export interface RasterExportResult {
  path: string;
  fontsMissing: boolean;
}

type Progress = (done: number, total: number) => void;

/** PDF 내보내기: 슬라이드마다 그림 한 장 = 한 쪽. width 는 쪽 그림 폭 (px) */
export async function exportPdf(range: SlideRange, width: number, includeHidden: boolean, onProgress?: Progress): Promise<RasterExportResult | null> {
  if (!hasBackend) return null;
  await settle();
  const picked = pickSlides(range, includeHidden);
  if (!picked.ids.length) {
    editor().setError("내보낼 슬라이드가 없습니다. 슬라이드 번호를 확인하세요.");
    return null;
  }
  const title = editor().doc?.meta.title || "프레젠테이션";
  const path = await save({ defaultPath: `${title}.pdf`, filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (!path) return null;
  try {
    const { blobs, fontsMissing } = await renderSlideImages(picked.ids, { width, type: "image/jpeg", quality: 0.92 }, onProgress);
    const { w, h } = stageSize();
    const saved = await sendImages("export_pdf", blobs, { path, title, width: w, height: h });
    return { path: saved, fontsMissing };
  } catch (e) {
    editor().setError(`PDF 내보내기 실패: ${e}`);
    return null;
  }
}

/** 그림 내보내기 (PNG·JPG). 한 장이면 그 파일로, 여러 장이면 고른 이름의 폴더에 슬라이드마다 */
export async function exportImages(kind: "png" | "jpg", range: SlideRange, width: number, includeHidden: boolean, onProgress?: Progress): Promise<RasterExportResult | null> {
  if (!hasBackend) return null;
  await settle();
  const picked = pickSlides(range, includeHidden);
  if (!picked.ids.length) {
    editor().setError("내보낼 슬라이드가 없습니다. 슬라이드 번호를 확인하세요.");
    return null;
  }
  const title = editor().doc?.meta.title || "프레젠테이션";
  const single = picked.ids.length === 1;
  const name = single ? `${title}-${picked.numbers[0]}` : title;
  const path = await save({
    defaultPath: `${name}.${kind}`,
    filters: [kind === "png" ? { name: "PNG 그림", extensions: ["png"] } : { name: "JPEG 그림", extensions: ["jpg", "jpeg"] }],
  });
  if (!path) return null;
  try {
    const type = kind === "png" ? "image/png" : "image/jpeg";
    const { blobs, fontsMissing } = await renderSlideImages(picked.ids, { width, type, quality: 0.92 }, onProgress);
    const withExt = /\.(png|jpe?g)$/i.test(path) ? path : `${path}.${kind}`;
    const saved = await sendImages("export_images", blobs, { path: withExt, numbers: picked.numbers, folder: !single });
    return { path: saved, fontsMissing };
  } catch (e) {
    editor().setError(`그림 내보내기 실패: ${e}`);
    return null;
  }
}
