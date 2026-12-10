import { invoke, isTauri } from "@tauri-apps/api/core";

/** 코어 Presentation 중 UI가 현재 쓰는 부분만 (전체 스키마는 crates/slideflow-core/src/model.rs). */
export interface Presentation {
  meta: { title: string; schemaVersion: number; size: { width: number; height: number } };
  slides: { id: string }[];
}

/** 코어 Command (JSON, "type" 태그). 예: { type: "setFrames", frames: [["e3", {x,y,w,h,rotation}]] } */
export type Command = { type: string } & Record<string, unknown>;

export interface EditorStatus {
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
}

/** Tauri 밖(브라우저에서 npm run dev)에서는 IPC가 없으므로 빈 스테이지만 보여 준다. */
export const hasBackend = isTauri();

export const api = {
  getDocument: () => invoke<Presentation>("get_document"),
  applyCommand: (command: Command) => invoke<EditorStatus>("apply_command", { command }),
  undo: () => invoke<EditorStatus>("undo"),
  redo: () => invoke<EditorStatus>("redo"),
  renderSlide: (slideId: string) => invoke<string>("render_slide", { slideId }),
  runtimeCss: () => invoke<string>("runtime_css"),
};
