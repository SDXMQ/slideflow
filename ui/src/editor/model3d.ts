import { invoke } from "@tauri-apps/api/core";
import { hasBackend } from "../ipc.ts";
import type { Asset, Id, Model3dContent } from "../model.ts";
import { insertElement, newElement } from "./actions.ts";
import { addAsset, centered, pickFile } from "./insert.ts";
import { findElement, openObjectPane, setContent } from "./objects.ts";
import { editor } from "./store.ts";

/**
 * 3D 모델 삽입과 정지 그림. 그리기는 내보낸 HTML 과 같은 런타임 모듈(runtime/effects/model3d.js,
 * effects/runtime.ts 가 번들에 싣는다)의 window.SlideFlowModel3D 를 쓴다.
 */

export interface ModelScene {
  tris: number;
}
export interface ModelView {
  kind: "webgl" | "soft";
  draw(yaw: number, pitch: number, zoom: number): void;
  dispose(): void;
}
interface Model3dApi {
  parse(bytes: Uint8Array, mime: string): Promise<ModelScene>;
  createView(canvas: HTMLCanvasElement, scene: ModelScene, opts: { color?: string | null }, preserve?: boolean): { view: ModelView; canvas: HTMLCanvasElement } | null;
  poster(bytes: Uint8Array, mime: string, opts: { yaw: number; pitch: number; zoom: number; color?: string | null }, w: number, h: number): Promise<Blob>;
  dragRotate(target: HTMLElement, state: { yaw: number; pitch: number }, onChange: (s: { yaw: number; pitch: number }) => void): () => void;
}

export const model3dApi = () => (window as unknown as { SlideFlowModel3D?: Model3dApi }).SlideFlowModel3D;

export const MODEL_ACCEPT = ".glb,.gltf,.obj,.stl";

export function modelMime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase();
  return ext === "gltf" ? "model/gltf+json" : ext === "obj" ? "model/obj" : ext === "stl" ? "model/stl" : "model/gltf-binary";
}

/** 모델 바이트 (에셋 id 별로 한 번만 가져온다) */
const bytesCache = new Map<Id, Promise<Uint8Array>>();
export function modelBytes(assetId: Id): Promise<Uint8Array> {
  let p = bytesCache.get(assetId);
  if (!p) {
    p = invoke<ArrayBuffer>("get_asset", { assetId }).then((b) => new Uint8Array(b));
    p.catch(() => bytesCache.delete(assetId));
    bytesCache.set(assetId, p);
  }
  return p;
}

export function modelAsset(assetId: Id): Asset | undefined {
  return editor().doc?.assets.find((a) => a.id === assetId);
}

/** 상자 비율에 맞춘 정지 그림 크기 (긴 쪽 1200px) */
function posterSize(w: number, h: number) {
  const s = 1200 / Math.max(w, h, 1);
  return { w: Math.max(16, Math.round(w * s)), h: Math.max(16, Math.round(h * s)) };
}

async function makePoster(bytes: Uint8Array, mime: string, c: Pick<Model3dContent, "yaw" | "pitch" | "zoom" | "color">, w: number, h: number): Promise<Asset | null> {
  const api = model3dApi();
  if (!api) return null;
  const size = posterSize(w, h);
  const blob = await api.poster(bytes, mime, { yaw: c.yaw, pitch: c.pitch, zoom: c.zoom, color: c.color }, size.w, size.h);
  return addAsset(new File([blob], "poster.png", { type: "image/png" }), "image", size);
}

/** 3D 모델: 파일 선택 → 읽어 보기(못 읽으면 알림) → 에셋·정지 그림 → 요소 */
export async function insertModel3d() {
  if (!hasBackend) return;
  const file = await pickFile(MODEL_ACCEPT);
  if (!file) return;
  try {
    const api = model3dApi();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = modelMime(file.name);
    if (api) await api.parse(bytes, mime); // 형식 확인
    const asset = await addAsset(file, "model");
    bytesCache.set(asset.id, Promise.resolve(bytes));
    const frame = centered(900, 700);
    const content: Model3dContent = { assetId: asset.id, yaw: 30, pitch: 15, zoom: 1, autoRotate: true, rotateSpeed: 20, interactive: true };
    const poster = await makePoster(bytes, asset.mime, content, frame.w, frame.h).catch(() => null);
    const id = await insertElement(newElement({ type: "model3d", ...content, posterAssetId: poster?.id }, frame));
    if (id) openObjectPane("model3d");
  } catch (e) {
    editor().setError(`3D 모델을 열 수 없습니다: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 보기(각도·확대·색)를 바꾸고 정지 그림을 다시 만든다. Undo 1단계. */
export async function setModelView(elementId: Id, patch: Partial<Model3dContent>) {
  const el = findElement(elementId);
  if (!el || el.content.type !== "model3d") return;
  const next = { ...el.content, ...patch };
  const asset = modelAsset(next.assetId);
  const needPoster = ["yaw", "pitch", "zoom", "color"].some((k) => k in patch);
  if (asset && needPoster) {
    try {
      const bytes = await modelBytes(asset.id);
      const poster = await makePoster(bytes, asset.mime, next, el.frame.w, el.frame.h);
      if (poster) next.posterAssetId = poster.id;
    } catch (e) {
      editor().setError(`정지 그림을 만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  await setContent(elementId, next);
}
