import { invoke } from "@tauri-apps/api/core";
import { hasBackend } from "../ipc.ts";
import { computeSlideDurations } from "./captureUtils.ts";
import { pickSlides, type RasterExportResult, type SlideRange } from "./exportRaster.ts";
import { settle } from "./file.ts";
import { renderSlideImages, stageSize } from "./raster.ts";
import { editor } from "./store.ts";

type Progress = (done: number, total: number) => void;

/** 애니메이션 GIF 내보내기: 슬라이드 PNG들을 코어 GifEncoder로 묶어 .gif 저장 */
export async function exportGif(
  range: SlideRange,
  width: number,
  delayMs: number,
  includeHidden: boolean,
  loopForever = true,
  onProgress?: Progress,
): Promise<RasterExportResult | null> {
  if (!hasBackend) return null;
  await settle();
  const picked = pickSlides(range, includeHidden);
  if (!picked.ids.length) {
    editor().setError("GIF로 내보낼 슬라이드가 없습니다.");
    return null;
  }
  try {
    const pickedOk = await invoke<boolean>("pick_export_gif");
    if (!pickedOk) return null;
    const { blobs, fontsMissing } = await renderSlideImages(picked.ids, { width, type: "image/png" }, onProgress);
    const parts = await Promise.all(blobs.map((b) => b.arrayBuffer()));
    const sizes = parts.map((p) => p.byteLength);
    const body = new Uint8Array(sizes.reduce((a, b) => a + b, 0));
    let at = 0;
    for (const p of parts) {
      body.set(new Uint8Array(p), at);
      at += p.byteLength;
    }
    const meta = encodeURIComponent(JSON.stringify({ sizes, delayMs, loopForever }));
    const path = await invoke<string>("export_gif", body, { headers: { "x-sf-meta": meta } });
    return { path, fontsMissing };
  } catch (e) {
    editor().setError(`GIF 내보내기 실패: ${e}`);
    return null;
  }
}

/** WebM 비디오 내보내기: 각 슬라이드를 오프스크린 캔버스에 그려 MediaRecorder로 WebM 녹화 후 저장 */
export async function exportVideo(
  range: SlideRange,
  width: number,
  defaultSec: number,
  includeHidden: boolean,
  onProgress?: Progress,
): Promise<RasterExportResult | null> {
  if (!hasBackend) return null;
  if (typeof MediaRecorder === "undefined") {
    editor().setError("이 환경에서는 비디오 인코딩(MediaRecorder)을 지원하지 않습니다.");
    return null;
  }
  await settle();
  const doc = editor().doc;
  const picked = pickSlides(range, includeHidden);
  if (!doc || !picked.ids.length) {
    editor().setError("비디오로 내보낼 슬라이드가 없습니다.");
    return null;
  }
  try {
    const pickedOk = await invoke<boolean>("pick_export_video");
    if (!pickedOk) return null;

    const { blobs, fontsMissing } = await renderSlideImages(picked.ids, { width, type: "image/png" }, onProgress);
    const bitmaps = await Promise.all(blobs.map((b) => createImageBitmap(b)));
    const durations = computeSlideDurations(doc, picked.ids, defaultSec);

    const { w, h } = stageSize();
    const outW = Math.max(2, Math.round(width));
    const outH = Math.max(2, Math.round((outW * h) / Math.max(1, w)));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("비디오용 캔버스를 만들 수 없습니다.");

    const stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
    const mr = MediaRecorder.isTypeSupported(mime) ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const doneBlob = new Promise<Blob>((resolve) => {
      mr.onstop = () => resolve(new Blob(chunks, { type: mr.mimeType || "video/webm" }));
    });
    mr.start(250);

    try {
      const fadeMs = 300;
      for (let i = 0; i < bitmaps.length; i++) {
        const cur = bitmaps[i];
        const next = bitmaps[i + 1];
        const dur = durations[i];
        const t0 = performance.now();
        while (true) {
          const el = performance.now() - t0;
          if (el >= dur) break;
          ctx.globalAlpha = 1;
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, outW, outH);
          ctx.drawImage(cur, 0, 0, outW, outH);
          if (next && dur > fadeMs && el > dur - fadeMs) {
            ctx.globalAlpha = Math.min(1, Math.max(0, (el - (dur - fadeMs)) / fadeMs));
            ctx.drawImage(next, 0, 0, outW, outH);
          }
          await new Promise((r) => setTimeout(r, 33));
        }
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(bitmaps[bitmaps.length - 1], 0, 0, outW, outH);
      await new Promise((r) => setTimeout(r, 80));
    } finally {
      bitmaps.forEach((b) => b.close());
      if (mr.state !== "inactive") mr.stop();
      stream.getTracks().forEach((t) => t.stop());
    }

    const webmBlob = await doneBlob;
    const bytes = new Uint8Array(await webmBlob.arrayBuffer());
    const path = await invoke<string>("export_video", bytes);
    return { path, fontsMissing };
  } catch (e) {
    editor().setError(`비디오 내보내기 실패: ${e}`);
    return null;
  }
}
