import type { ShapeKind } from "../model.ts";
import { insertElement, newElement } from "./actions.ts";
import { insertPictureFile, stageSize } from "./insert.ts";
import { editor } from "./store.ts";

/** 슬라이드 우하단에 발표자 카메오(실시간 카메라) 개체 삽입 */
export async function insertCameo(shape: ShapeKind | null = "ellipse") {
  const { width, height } = stageSize();
  const sz = Math.round(Math.min(width, height) * 0.32);
  const frame = {
    x: Math.round(width - sz - 64),
    y: Math.round(height - sz - 56),
    w: sz,
    h: sz,
    rotation: 0,
  };
  const el = newElement({ type: "cameo", shape, mirror: true, autoplay: true }, frame);
  el.lockAspect = true;
  el.name = "카메오";
  return insertElement(el);
}

/** 화면/창을 1장 캡처해 현재 슬라이드에 그림 요소로 삽입 */
export async function captureScreenshot(): Promise<boolean> {
  const md = navigator.mediaDevices;
  if (!md?.getDisplayMedia) {
    editor().setError("이 환경에서는 화면 캡처를 지원하지 않습니다.");
    return false;
  }
  let stream: MediaStream | null = null;
  try {
    stream = await md.getDisplayMedia({ video: true, audio: false });
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("화면을 불러올 수 없습니다"));
      void video.play().catch(() => {});
    });
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("캔버스를 만들 수 없습니다");
    ctx.drawImage(video, 0, 0, w, h);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG 생성 실패"))), "image/png"),
    );
    const file = new File([blob], `screenshot-${Date.now()}.png`, { type: "image/png" });
    return (await insertPictureFile(file)) !== null;
  } catch (e) {
    if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) return false;
    editor().setError(`스크린샷 실패: ${e}`);
    return false;
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
  }
}
